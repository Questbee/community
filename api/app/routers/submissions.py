import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy import func, select, true
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.access import STAFF, is_uuid
from app.auth import get_current_user, get_device_auth
from app.db import get_db
from app.models.core import (
    DeviceToken,
    Form,
    FormVersion,
    MediaFile,
    Project,
    Submission,
    SubmissionEdit,
    User,
)
from app.routers.webhooks import fire_webhooks_for_submission
from app.schemas.submissions import BulkSubmissionRequest, SubmissionCreate
from app.science.schema import check_answers

router = APIRouter()
logger = logging.getLogger("questbee")


def _validate_submission_data(schema: dict, data: dict) -> list[str]:
    """What's wrong with a record, in words. Questions hidden by skip logic don't count."""
    return [p.message for p in check_answers(schema.get("fields", []), data)]


async def _process_submission(
    sub: SubmissionCreate,
    db: AsyncSession,
    user_id: str | None = None,
    tenant_id: str | None = None,
    source: str = "web",
    strict: bool = True,
) -> tuple[str, str, str | None]:
    """Returns (status, id_or_uuid, error_or_form_id)
    status: 'accepted' | 'ignored' | 'error'
    Third element is form_id on accepted, None on ignored, error message on error.

    With strict=False (phones), incomplete or odd answers are stored and flagged for
    review: the person has left the site, and a refused record would be lost.
    """
    if sub.local_uuid:
        existing = await db.execute(select(Submission).where(Submission.local_uuid == sub.local_uuid))
        existing_sub = existing.scalar_one_or_none()
        if existing_sub:
            # Return the server submission ID so the client can upload media files
            # for this already-accepted submission.
            return "ignored", existing_sub.id, None

    row = (await db.execute(
        select(FormVersion).join(Form, FormVersion.form_id == Form.id).join(Project, Form.project_id == Project.id)
        .where(FormVersion.id == sub.form_version_id, Project.tenant_id == tenant_id)
    )).scalar_one_or_none() if is_uuid(sub.form_version_id) else None
    if not row:
        return "error", sub.local_uuid or "", f"form_version_id '{sub.form_version_id}' not found"

    if strict:
        errors = _validate_submission_data(row.schema_json, sub.data_json)
        if errors:
            return "error", sub.local_uuid or "", "; ".join(errors)

    submission = Submission(
        form_version_id=sub.form_version_id,
        user_id=user_id,
        device_id=sub.device_id,
        local_uuid=sub.local_uuid,
        data_json=sub.data_json,
        collected_at=sub.collected_at,
        started_at=sub.started_at,
        submitted_at=datetime.now(timezone.utc),
        source=source,
        review_status="new",
    )
    db.add(submission)
    await db.flush()
    return "accepted", submission.id, row.form_id


@router.post("", status_code=201, include_in_schema=False)
@router.post("/", status_code=201)
async def submit(
    body: SubmissionCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    status, id_or_uuid, extra = await _process_submission(
        body, db, user_id=current_user.id, tenant_id=current_user.tenant_id)
    await db.commit()
    if status == "error":
        raise HTTPException(status_code=422, detail=extra)
    if status == "accepted" and extra:
        await fire_webhooks_for_submission(
            extra,  # form_id
            {"submission_id": id_or_uuid, "form_id": extra, "data": body.data_json},
            background_tasks,
            db,
        )
    return {"id": id_or_uuid, "status": status}


@router.post("/bulk")
async def submit_bulk(
    body: BulkSubmissionRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    device: DeviceToken = Depends(get_device_auth),
):
    """Sync from a paired phone."""
    if len(body.submissions) > 100:
        raise HTTPException(status_code=400, detail="Maximum 100 submissions per bulk request")
    accepted, ignored, errors = [], [], []
    webhook_events: list[tuple[str, str]] = []  # (form_id, submission_id)
    for sub in body.submissions:
        # The app may say which member of the team was signed in; anything else is the phone's owner.
        owner = device.user_id
        if sub.user_id and sub.user_id != owner and is_uuid(sub.user_id) and (await db.execute(
                select(User.id).where(User.id == sub.user_id, User.tenant_id == device.tenant_id))).scalar_one_or_none():
            owner = sub.user_id
        try:
            # A savepoint per record: one bad row must not undo the ones around it.
            async with db.begin_nested():
                status, id_or_uuid, extra = await _process_submission(
                    sub, db, user_id=owner, tenant_id=device.tenant_id, source="phone", strict=False)
        except Exception:
            logger.exception("Could not store submission %s", sub.local_uuid)
            errors.append({"local_uuid": sub.local_uuid, "error": "The server could not store this record"})
            continue
        if status == "accepted":
            # Include local_uuid so the mobile client can match server IDs
            # without relying on fragile index correspondence.
            accepted.append({"local_uuid": sub.local_uuid, "id": id_or_uuid})
            webhook_events.append((extra or "", id_or_uuid))
        elif status == "ignored":
            ignored.append({"local_uuid": sub.local_uuid, "id": id_or_uuid})
        else:
            errors.append({"local_uuid": sub.local_uuid, "error": extra})
    await db.commit()
    for form_id, sub_id in webhook_events:
        await fire_webhooks_for_submission(
            form_id,
            {"submission_id": sub_id, "form_id": form_id},
            background_tasks,
            db,
        )
    return {"accepted": accepted, "ignored": ignored, "errors": errors}


def _visible_to(user: User):
    """Field workers see what they collected; managers and admins see everything."""
    return true() if user.role in STAFF else Submission.user_id == user.id


@router.get("", include_in_schema=False)
@router.get("/")
async def list_submissions(
    form_id: str | None = None,
    status: str | None = None,
    page: int = Query(1, ge=1),
    per_page: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # Alias User to avoid conflicts with the current_user dependency.
    Submitter = aliased(User, name="submitter")

    q = (
        select(Submission, Submitter.email.label("submitted_by_email"), Form.id.label("form_id"), Form.name.label("form_name"))
        .join(FormVersion, Submission.form_version_id == FormVersion.id)
        .join(Form, FormVersion.form_id == Form.id)
        .join(Project, Form.project_id == Project.id)
        .outerjoin(Submitter, Submission.user_id == Submitter.id)
        .where(Project.tenant_id == current_user.tenant_id, _visible_to(current_user))
        .order_by(Submission.submitted_at.desc(), Submission.id)
        .offset((page - 1) * per_page)
        .limit(per_page)
    )
    if form_id:
        q = q.where(Form.id == form_id)
    if status:
        q = q.where(Submission.review_status == status)

    result = await db.execute(q)
    rows = result.all()
    return [
        {
            "id": sub.id,
            "form_version_id": sub.form_version_id,
            "local_uuid": sub.local_uuid,
            "data_json": sub.data_json,
            "collected_at": sub.collected_at,
            "submitted_at": sub.submitted_at,
            "submitted_by_email": submitted_by_email,
            "review_status": sub.review_status,
            "source": sub.source,
            "form_id": form_id,
            "form_name": form_name,
        }
        for sub, submitted_by_email, form_id, form_name in rows
    ]


@router.get("/summary")
async def submissions_summary(
    days: int = Query(14, ge=1, le=90),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Counts for the dashboard: totals, per form, and per day for the last `days` days (UTC)."""
    scope = (
        select(Submission.id, Submission.submitted_at, Form.id.label("form_id"))
        .join(FormVersion, Submission.form_version_id == FormVersion.id)
        .join(Form, FormVersion.form_id == Form.id)
        .join(Project, Form.project_id == Project.id)
        .where(Project.tenant_id == current_user.tenant_id, _visible_to(current_user))
        .subquery()
    )
    per_form = (await db.execute(
        select(scope.c.form_id, func.count(), func.max(scope.c.submitted_at)).group_by(scope.c.form_id)
    )).all()

    now = datetime.now(timezone.utc)
    since = (now - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    day = func.date_trunc("day", func.timezone("UTC", scope.c.submitted_at))
    per_day = dict((d.date().isoformat(), n) for d, n in (await db.execute(
        select(day, func.count()).where(scope.c.submitted_at >= since).group_by(day)
    )).all())

    return {
        "total": sum(n for _, n, _ in per_form),
        "last_7_days": sum(n for d, n in per_day.items() if d >= (now - timedelta(days=6)).date().isoformat()),
        "forms": [{"form_id": f, "count": n, "last_submitted_at": last} for f, n, last in per_form],
        "by_day": [
            {"date": (since + timedelta(days=i)).date().isoformat(), "count": per_day.get((since + timedelta(days=i)).date().isoformat(), 0)}
            for i in range(days)
        ],
    }


@router.get("/{submission_id}")
async def get_submission(
    submission_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Submission, FormVersion, Form)
        .join(FormVersion, Submission.form_version_id == FormVersion.id)
        .join(Form, FormVersion.form_id == Form.id)
        .join(Project, Form.project_id == Project.id)
        .where(Submission.id == submission_id, Project.tenant_id == current_user.tenant_id, _visible_to(current_user))
    )
    row = result.first()
    if not row:
        raise HTTPException(status_code=404, detail="Submission not found")
    sub, version, form = row

    # Resolve submitted_by_email from user_id if present.
    submitted_by_email: str | None = None
    if sub.user_id:
        user_result = await db.execute(select(User).where(User.id == sub.user_id))
        submitter = user_result.scalar_one_or_none()
        if submitter:
            submitted_by_email = submitter.email

    media_result = await db.execute(
        select(MediaFile).where(MediaFile.submission_id == submission_id)
    )
    media_files = media_result.scalars().all()
    edits = (await db.execute(
        select(SubmissionEdit).where(SubmissionEdit.submission_id == submission_id).order_by(SubmissionEdit.created_at)
    )).scalars().all()

    return {
        "id": sub.id,
        "form_id": form.id,
        "form_name": form.name,
        "form_version_id": sub.form_version_id,
        "version_num": version.version_num,
        "schema_fields": version.schema_json.get("fields", []),
        "data_json": sub.data_json,
        "collected_at": sub.collected_at,
        "submitted_at": sub.submitted_at,
        "submitted_by_email": submitted_by_email,
        "local_uuid": sub.local_uuid,
        "source": sub.source,
        "review_status": sub.review_status,
        "review_note": sub.review_note,
        "reviewed_by": sub.reviewed_by,
        "reviewed_at": sub.reviewed_at,
        "problems": [{"field_id": p.field_id, "message": p.message}
                     for p in check_answers(version.schema_json.get("fields", []), sub.data_json)],
        "edits": [{"field_id": e.field_id, "old_value": e.old_value, "new_value": e.new_value, "reason": e.reason,
                   "user_email": e.user_email, "created_at": e.created_at} for e in edits],
        "media_files": [
            {
                "id": mf.id,
                "field_name": mf.field_name,
                "mime_type": mf.mime_type,
                "size_bytes": mf.size_bytes,
            }
            for mf in media_files
        ],
    }
