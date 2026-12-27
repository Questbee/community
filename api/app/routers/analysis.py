"""Reviewing records, correcting them with a trail, and seeing what they say."""

from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.access import form_of, form_submissions, is_uuid, media_index, published_versions
from app.auth import require_role
from app.db import get_db
from app.models.core import Form, FormVersion, Project, Submission, SubmissionEdit, User
from app.science import quality
from app.science.expressions import calculate
from app.science.package import geometry
from app.science.schema import answers, get_at, merge_versions, paths, set_at

router = APIRouter()
staff = require_role("admin", "manager")


class Review(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)
    status: Literal["new", "approved", "flagged", "rejected"]
    note: str | None = Field(None, max_length=2000)


@router.post("/submissions/review")
async def review(body: Review, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    """Set the review status of one or many records. Returns the previous ones, so it can be undone."""
    ids = [i for i in body.ids if is_uuid(i)]
    subs = (
        (
            await db.execute(
                select(Submission)
                .join(FormVersion, Submission.form_version_id == FormVersion.id)
                .join(Form, FormVersion.form_id == Form.id)
                .join(Project, Form.project_id == Project.id)
                .where(Submission.id.in_(ids), Project.tenant_id == user.tenant_id)
            )
        )
        .scalars()
        .all()
    )
    if not subs:
        raise HTTPException(status_code=404, detail="Record not found")
    before = [{"id": s.id, "status": s.review_status, "note": s.review_note} for s in subs]
    for s in subs:
        s.review_status = body.status
        if body.note is not None:
            s.review_note = body.note.strip() or None
        s.reviewed_by, s.reviewed_at = user.email, datetime.now(timezone.utc)
    await db.commit()
    return {"updated": len(subs), "before": before}


class Correction(BaseModel):
    field_id: str
    value: Any = None
    reason: str = Field(min_length=3, max_length=1000)


@router.patch("/submissions/{submission_id}/answers")
async def correct(
    submission_id: str,
    body: Correction,
    user: User = Depends(staff),
    db: AsyncSession = Depends(get_db),
):
    """Correct one answer. The value as collected is kept in the log, with the reason."""
    row = (
        (
            await db.execute(
                select(Submission, FormVersion)
                .join(FormVersion, Submission.form_version_id == FormVersion.id)
                .join(Form, FormVersion.form_id == Form.id)
                .join(Project, Form.project_id == Project.id)
                .where(Submission.id == submission_id, Project.tenant_id == user.tenant_id)
                .with_for_update(of=Submission)
            )
        ).first()
        if is_uuid(submission_id)
        else None
    )
    if not row:
        raise HTTPException(status_code=404, detail="Record not found")
    sub, version = row
    fields = version.schema_json.get("fields", [])
    path, field = next(((p, f) for p, f, _ in paths(fields) if p[-1] == body.field_id), ((), {}))
    if not path:
        raise HTTPException(status_code=404, detail="That question isn't in this form")
    if field["type"] == "calculated":
        raise HTTPException(
            status_code=422,
            detail="Calculated values follow from the others: correct those instead",
        )
    if field["type"] in ("photo", "audio", "file", "signature", "geotrace", "route", "repeat"):
        raise HTTPException(status_code=422, detail="This kind of answer can't be corrected here")

    changes = [(path, get_at(sub.data_json, path), body.value, body.reason.strip())]
    data = set_at(sub.data_json, path, body.value)
    # Calculated answers that depended on it move with it, and say so.
    for p, f, _ in paths(fields):
        if f["type"] == "calculated":
            old, new = (
                get_at(data, p),
                calculate(f.get("expression"), {**data, **answers(fields, data)}),
            )
            if old != new:
                changes.append((p, old, new, f"Recalculated after correcting {body.field_id}"))
                data = set_at(data, p, new)
    sub.data_json = data
    for p, old, new, why in changes:
        db.add(
            SubmissionEdit(
                submission_id=sub.id,
                user_email=user.email,
                field_id=p[-1],
                old_value=old,
                new_value=new,
                reason=why,
            )
        )
    await db.commit()
    return {"changed": [p[-1] for p, *_ in changes]}


@router.get("/forms/{form_id}/results")
async def results(form_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    """Everything the results page draws: a summary per question, positions, and records to check."""
    form, project = await form_of(form_id, user.tenant_id, db)
    versions = await published_versions(form_id, db)
    subs = await form_submissions(form_id, db)
    media = await media_index(form_id, db)
    fields_of = {v.id: v.schema_json.get("fields", []) for v in versions}
    questions = merge_versions([(v.version_num, fields_of[v.id]) for v in versions])
    flags = quality.check_dataset(questions, subs, fields_of, {k: v for k, v in media.items()})
    counted = [s for s in subs if s.review_status != "rejected"]

    places = []
    for s in counted:
        vals = answers(fields_of.get(s.form_version_id, []), s.data_json)
        for q in questions:
            geom = geometry(q.type, vals.get(q.id))
            if geom:
                places.append(
                    {
                        "id": s.id,
                        "question": q.id,
                        "label": q.label,
                        "geometry": geom,
                        "status": s.review_status,
                        "flagged": s.id in flags,
                    }
                )
    status = {k: 0 for k in ("new", "approved", "flagged", "rejected")}
    for s in subs:
        status[s.review_status] = status.get(s.review_status, 0) + 1
    study = project.study_json or {}
    return {
        "form": {"id": form.id, "name": form.name, "versions": len(versions)},
        "project": {"id": project.id, "name": project.name},
        "total": len(subs),
        "counted": len(counted),
        "status": status,
        "questions": quality.summarise(questions, counted, fields_of),
        "places": places[:5000],
        "places_total": len(places),
        "to_check": [
            {
                "id": s.id,
                "collected_at": s.collected_at or s.submitted_at,
                "status": s.review_status,
                "flags": flags[s.id],
            }
            for s in reversed(subs)
            if s.id in flags and s.review_status in ("new", "flagged")
        ][:500],
        "study_missing": [
            k for k in ("title", "summary", "authors", "licence") if not study.get(k)
        ],
    }
