"""
What people without an account can reach: an open form, and a study's page.

Nothing here lists forms, returns answers, or says who collected them.
"""

import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Request, UploadFile
from fastapi import Form as FormField
from jose import JWTError, jwt
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.access import RateLimit, caller
from app.auth import ALGORITHM
from app.config import settings
from app.db import get_db
from app.models.core import Form, FormVersion, MediaFile, Project, Submission
from app.routers.media import store_media
from app.routers.submissions import _process_submission
from app.routers.webhooks import fire_webhooks_for_submission
from app.schemas.submissions import SubmissionCreate
from app.science.package import geometry
from app.science.schema import answers, media_fields, paths

router = APIRouter()
# Generous enough for a classroom behind one address.
send_limit = RateLimit(
    60, 60, "Too many answers from this connection. Wait a minute and send again."
)
file_limit = RateLimit(200, 600, "Too many files from this connection. Try again in a few minutes.")

MAX_ANSWERS_BYTES = 1_000_000
MAX_FILE = 15 * 1024 * 1024
MAX_FILES = 20
# What strangers may upload. No SVG or HTML: opened from the dashboard, those can run scripts.
SIGNATURES = {
    "image/jpeg": rb"\xff\xd8\xff",
    "image/png": rb"\x89PNG",
    "image/webp": rb"RIFF....WEBP",
    "application/pdf": rb"%PDF-",
    "image/heic": rb"....ftyp(heic|heix|mif1|msf1|hevc)",
    "audio/mp4": rb"....ftyp(M4A|mp4|iso|3gp)",
    "audio/mpeg": rb"ID3|\xff[\xfb\xf3\xf2]",
    "audio/ogg": rb"OggS",
    "audio/webm": rb"\x1a\x45\xdf\xa3",
    "audio/wav": rb"RIFF....WAVE",
}


async def _open_form(token: str, db: AsyncSession) -> tuple[Form, FormVersion, Project]:
    row = (
        await db.execute(
            select(Form, FormVersion, Project)
            .join(Project, Form.project_id == Project.id)
            .join(FormVersion, FormVersion.id == Form.current_version_id)
            .where(Form.public_token == token, FormVersion.published_at.isnot(None))
        )
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="This link doesn't lead to a form")
    if not (row[0].public_json or {}).get("open"):
        raise HTTPException(status_code=410, detail="This form isn't taking answers right now")
    return row[0], row[1], row[2]


def _about(p: Project) -> dict:
    st = p.study_json or {}
    return {
        "title": st.get("title") or p.name,
        "summary": st.get("summary") or p.description or "",
        "authors": [
            {
                "name": a.get("name"),
                "affiliation": a.get("affiliation", ""),
                "orcid": a.get("orcid", ""),
            }
            for a in st.get("authors", [])
        ],
        **{k: st.get(k, "") for k in ("ethics", "funding", "licence", "doi", "contact")},
        "slug": p.public_slug,
    }


@router.get("/forms/{token}")
async def get_public_form(token: str, db: AsyncSession = Depends(get_db)):
    form, version, project = await _open_form(token, db)
    conf = form.public_json or {}
    return {
        "name": form.name,
        "version_id": version.id,
        "schema_json": version.schema_json,
        "consent": conf.get("consent", ""),
        "thanks": conf.get("thanks", ""),
        "study": _about(project),
    }


class PublicAnswers(BaseModel):
    version_id: str
    local_uuid: str
    data_json: dict
    started_at: datetime | None = None
    consent: bool = False
    website: str = ""  # hidden from people; programs that fill in everything give themselves away


@router.post("/forms/{token}/submit", status_code=201)
async def submit_public(
    token: str,
    body: PublicAnswers,
    request: Request,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    if int(request.headers.get("content-length") or 0) > MAX_ANSWERS_BYTES:
        raise HTTPException(status_code=413, detail="These answers are too large to send")
    send_limit.check(caller(request))
    form, current, project = await _open_form(token, db)
    if (form.public_json or {}).get("consent") and not body.consent:
        raise HTTPException(status_code=422, detail="Please agree to take part first")
    if body.website:
        return {"id": None, "receipt": None}
    # Someone may have had the page open while a new version was published: take the version they saw.
    version = (
        (
            await db.execute(
                select(FormVersion).where(
                    FormVersion.id == body.version_id,
                    FormVersion.form_id == form.id,
                    FormVersion.published_at.isnot(None),
                )
            )
        ).scalar_one_or_none()
        if re.fullmatch(r"[0-9a-f-]{36}", body.version_id)
        else None
    )
    status, sid, extra = await _process_submission(
        SubmissionCreate(
            form_version_id=(version or current).id,
            local_uuid=f"public:{form.id}:{body.local_uuid[:64]}",
            data_json=body.data_json,
            started_at=body.started_at,
            collected_at=datetime.now(timezone.utc),
        ),
        db,
        tenant_id=project.tenant_id,
        source="public",
    )
    await db.commit()
    if status == "error":
        raise HTTPException(status_code=422, detail=extra)
    if status == "accepted":
        await fire_webhooks_for_submission(
            form.id,
            {"submission_id": sid, "form_id": form.id, "data": body.data_json},
            background,
            db,
        )
    receipt = jwt.encode(
        {
            "sub": sid,
            "tenant": project.tenant_id,
            "type": "receipt",
            "exp": datetime.now(timezone.utc) + timedelta(hours=2),
        },
        settings.secret_key,
        algorithm=ALGORITHM,
    )
    return {"id": sid, "receipt": receipt}


@router.post("/media", status_code=201)
async def upload_public(
    request: Request,
    receipt: str = FormField(...),
    field_name: str = FormField(...),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    """A photo or file for answers just sent. The receipt from `submit` is the permission."""
    file_limit.check(caller(request))
    try:
        claim = jwt.decode(receipt, settings.secret_key, algorithms=[ALGORITHM])
    except JWTError:
        claim = {}
    if claim.get("type") != "receipt":
        raise HTTPException(
            status_code=401, detail="Too much time has passed since these answers were sent"
        )
    fields = (
        await db.execute(
            select(FormVersion.schema_json)
            .join(Submission, Submission.form_version_id == FormVersion.id)
            .where(Submission.id == claim["sub"])
        )
    ).scalar_one_or_none()
    if not fields or field_name not in media_fields(fields.get("fields", [])):
        raise HTTPException(status_code=422, detail="That question doesn't take files")
    have = (
        await db.execute(select(func.count()).where(MediaFile.submission_id == claim["sub"]))
    ).scalar() or 0
    if have >= MAX_FILES:
        raise HTTPException(status_code=422, detail=f"At most {MAX_FILES} files per answer")
    head = await file.read(MAX_FILE + 1)
    if len(head) > MAX_FILE:
        raise HTTPException(status_code=413, detail="The file is larger than 15 MB")
    kind = next((m for m, sig in SIGNATURES.items() if re.match(sig, head[:16], re.S)), None)
    if not kind:
        raise HTTPException(status_code=415, detail="Send a photo, a sound recording or a PDF")
    await file.seek(0)
    file.headers = file.headers.mutablecopy()  # what it is, not what it claims to be
    file.headers["content-type"] = kind
    out = await store_media(claim["sub"], claim["tenant"], field_name, file, db)
    return {"id": out["id"]}


@router.get("/studies/{study_slug}")
async def get_public_study(study_slug: str, db: AsyncSession = Depends(get_db)):
    p = (
        await db.execute(select(Project).where(Project.public_slug == study_slug))
    ).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="This study has no public page")
    rows = (
        await db.execute(
            select(Submission, FormVersion.schema_json)
            .join(FormVersion, Submission.form_version_id == FormVersion.id)
            .join(Form, FormVersion.form_id == Form.id)
            .where(Form.project_id == p.id, Submission.review_status != "rejected")
            .order_by(Submission.submitted_at.desc())
            .limit(20000)
        )
    ).all()
    days: dict[str, int] = {}
    for s, _ in rows:
        d = s.submitted_at.date().isoformat()
        days[d] = days.get(d, 0) + 1
    squares: dict[tuple, int] = {}
    if (p.study_json or {}).get("show_map"):
        for s, schema in rows:
            fields = schema.get("fields", [])
            vals = answers(fields, s.data_json)
            for path, f, _ in paths(fields):
                # Rounded to 0.1° (about 11 km), and never for questions marked personal.
                geom = (
                    geometry(f["type"], vals.get(path[-1]), 1)
                    if f["type"] == "geopoint" and not f.get("personal")
                    else None
                )
                if geom:
                    key = tuple(geom["coordinates"])
                    squares[key] = squares.get(key, 0) + 1
    forms = (
        (
            await db.execute(
                select(Form)
                .join(FormVersion, FormVersion.id == Form.current_version_id)
                .where(
                    Form.project_id == p.id,
                    FormVersion.published_at.isnot(None),
                    Form.public_token.isnot(None),
                )
                .order_by(Form.created_at)
            )
        )
        .scalars()
        .all()
    )
    return {
        **_about(p),
        "methods": (p.study_json or {}).get("methods", ""),
        "keywords": (p.study_json or {}).get("keywords", []),
        "records": len(rows),
        "last_record": max(days, default=None),
        "active_days": len(days),
        "map": [{"lon": k[0], "lat": k[1], "count": n} for k, n in squares.items()],
        "forms": [
            {"name": f.name, "token": f.public_token}
            for f in forms
            if (f.public_json or {}).get("open")
        ],
    }
