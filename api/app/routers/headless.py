"""
Headless API — external integration surface for IoT, scripts, and AI agents.

All endpoints authenticate with an API key (X-API-Key header) and are scoped
to the key's tenant.  The surface is intentionally limited to:

  GET  /headless/projects              → discover projects
  GET  /headless/forms                 → list published forms
  GET  /headless/forms/{id}/schema     → read a form's published schema
  POST /headless/submit                → submit a response
  GET  /headless/forms/{id}/records.csv → read answers (keys with data:read)

Form and project management (create, edit, publish, delete) is only available
through the web dashboard (JWT auth).  External systems can collect data but
cannot modify the collection instruments.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.access import form_of
from app.auth import get_api_key_auth
from app.db import get_db
from app.models.core import ApiKey, Form, FormVersion, Project, Submission
from app.routers.export import build_dataset
from app.routers.submissions import _process_submission
from app.routers.webhooks import fire_webhooks_for_submission
from app.schemas.submissions import SubmissionCreate

router = APIRouter()


@router.get("/projects")
async def list_projects(
    api_key: ApiKey = Depends(get_api_key_auth),
    db: AsyncSession = Depends(get_db),
):
    """List all projects visible to this API key's tenant."""
    result = await db.execute(
        select(Project).where(Project.tenant_id == api_key.tenant_id)
    )
    return [
        {"id": p.id, "name": p.name, "description": p.description}
        for p in result.scalars().all()
    ]


@router.get("/forms")
async def list_forms(
    project_id: str | None = Query(default=None),
    api_key: ApiKey = Depends(get_api_key_auth),
    db: AsyncSession = Depends(get_db),
):
    """List published forms for this tenant, optionally filtered by project."""
    q = (
        select(Form, FormVersion)
        .join(Project, Form.project_id == Project.id)
        .join(FormVersion, Form.current_version_id == FormVersion.id)
        .where(
            Project.tenant_id == api_key.tenant_id,
            FormVersion.published_at.isnot(None),
        )
    )
    if project_id:
        q = q.where(Form.project_id == project_id)
    rows = (await db.execute(q)).all()
    return [
        {
            "id": form.id,
            "name": form.name,
            "project_id": form.project_id,
            "version_num": version.version_num,
        }
        for form, version in rows
    ]


@router.get("/forms/{form_id}/schema")
async def get_form_schema(
    form_id: str,
    api_key: ApiKey = Depends(get_api_key_auth),
    db: AsyncSession = Depends(get_db),
):
    """Return the published schema for a form.

    Only published forms are accessible.  Draft schemas are never exposed
    through the external API.
    """
    result = await db.execute(
        select(Form, FormVersion)
        .join(Project, Form.project_id == Project.id)
        .join(FormVersion, Form.current_version_id == FormVersion.id)
        .where(
            Form.id == form_id,
            Project.tenant_id == api_key.tenant_id,
            FormVersion.published_at.isnot(None),
        )
    )
    row = result.first()
    if not row:
        raise HTTPException(status_code=404, detail="Form not found or not published")
    form, version = row
    return {
        "id": form.id,
        "name": form.name,
        "version_num": version.version_num,
        "schema": version.schema_json,
    }


class HeadlessSubmitRequest(BaseModel):
    form_id: str
    data_json: dict
    collected_at: str | None = None
    local_uuid: str | None = None


def can_send(api_key: ApiKey) -> None:
    """Keys made only for reading can't write. Keys from before scopes existed have none, and still send."""
    if api_key.scopes and "data:read" in api_key.scopes and "headless:submit" not in api_key.scopes:
        raise HTTPException(status_code=403, detail="This key can only read answers.")


@router.post("/submit", status_code=201)
async def headless_submit(
    body: HeadlessSubmitRequest,
    background_tasks: BackgroundTasks,
    api_key: ApiKey = Depends(get_api_key_auth),
    db: AsyncSession = Depends(get_db),
):
    """Submit a form response via API key authentication.

    Validates the payload against the form's current published schema.
    Idempotent: submitting the same `local_uuid` twice returns 200 without
    creating a duplicate.
    """
    can_send(api_key)
    form, _ = await form_of(body.form_id, api_key.tenant_id, db)
    if api_key.project_id and form.project_id != api_key.project_id:
        raise HTTPException(status_code=404, detail="Form not found")
    version = (await db.execute(
        select(FormVersion).where(FormVersion.id == form.current_version_id, FormVersion.published_at.isnot(None))
    )).scalar_one_or_none() if form.current_version_id else None
    if not version:
        raise HTTPException(status_code=400, detail="Form has no published version")

    collected_at: datetime | None = None
    if body.collected_at:
        try:
            collected_at = datetime.fromisoformat(body.collected_at.replace("Z", "+00:00"))
        except ValueError:
            raise HTTPException(status_code=422, detail="collected_at must be an ISO 8601 date and time")
        if collected_at.tzinfo is None:
            collected_at = collected_at.replace(tzinfo=timezone.utc)

    status, id_or_uuid, extra = await _process_submission(
        SubmissionCreate(form_version_id=version.id, local_uuid=body.local_uuid, data_json=body.data_json,
                         collected_at=collected_at),
        db, tenant_id=api_key.tenant_id, source="api")
    await db.commit()
    if status == "error":
        raise HTTPException(status_code=422, detail=extra)
    if status == "ignored":
        return {"status": "ignored", "local_uuid": body.local_uuid}
    await fire_webhooks_for_submission(
        form.id, {"submission_id": id_or_uuid, "form_id": form.id, "data": body.data_json}, background_tasks, db)
    return {"status": "accepted", "id": id_or_uuid}


@router.get("/forms/{form_id}/records.csv")
async def read_records(
    form_id: str,
    api_key: ApiKey = Depends(get_api_key_auth),
    db: AsyncSession = Depends(get_db),
):
    """The form's records as CSV, for a script that keeps an analysis up to date.

    Needs a key with the `data:read` scope. Same columns as `data/records.csv` in the
    research package; rejected records are left out.
    """
    if "data:read" not in (api_key.scopes or []):
        raise HTTPException(status_code=403, detail="This key can only send data. Create one that can read answers.")
    form, project = await form_of(form_id, api_key.tenant_id, db)
    if api_key.project_id and form.project_id != api_key.project_id:
        raise HTTPException(status_code=404, detail="Form not found")
    data = await build_dataset(form, project, db, where=[Submission.review_status != "rejected"])
    return Response(data.records_csv(), media_type="text/csv; charset=utf-8")
