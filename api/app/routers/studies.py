"""Study details, public pages, form templates and XLSForm."""

import re
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.access import form_of, is_uuid
from app.auth import get_current_user, require_role
from app.db import get_db
from app.models.core import Form, FormVersion, Project, Submission, User
from app.routers.export import _slug, _stream
from app.science.package import slug
from app.science.templates import TEMPLATES
from app.science.xlsform import XLSFormError, export_xlsform, import_xlsform

router = APIRouter()
staff = require_role("admin", "manager")
MAX_XLSX = 5 * 1024 * 1024


class Author(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    affiliation: str = Field("", max_length=300)
    orcid: str = ""

    @field_validator("orcid")
    @classmethod
    def real_orcid(cls, v: str) -> str:
        v = v.strip().removeprefix("https://orcid.org/").upper()
        if not v:
            return ""
        digits = v.replace("-", "")
        if not re.fullmatch(r"\d{15}[\dX]", digits):
            raise ValueError("An ORCID looks like 0000-0002-1825-0097")
        total = 0
        for d in digits[:15]:
            total = (total + int(d)) * 2
        check = (12 - total % 11) % 11
        if ("X" if check == 10 else str(check)) != digits[15]:
            raise ValueError("That ORCID has a typo: its last digit doesn't fit")
        return "-".join(digits[i : i + 4] for i in range(0, 16, 4))


class Study(BaseModel):
    title: str = Field("", max_length=300)
    summary: str = Field("", max_length=5000)
    methods: str = Field("", max_length=20000)
    authors: list[Author] = Field(default_factory=list, max_length=100)
    keywords: list[str] = Field(default_factory=list, max_length=30)
    ethics: str = Field("", max_length=500)
    funding: str = Field("", max_length=1000)
    licence: Literal["", "CC-BY-4.0", "CC0-1.0", "CC-BY-NC-4.0", "ODbL-1.0"] = ""
    doi: str = Field("", max_length=200)
    contact: str = Field("", max_length=300)
    show_map: bool = False

    @field_validator("doi")
    @classmethod
    def bare_doi(cls, v: str) -> str:
        v = re.sub(r"^(https?://(dx\.)?doi\.org/|doi:)", "", v.strip(), flags=re.I)
        if v and not re.match(r"^10\.\d{4,9}/\S+$", v):
            raise ValueError("A DOI looks like 10.5281/zenodo.1234567")
        return v


async def _project(project_id: str, user: User, db: AsyncSession) -> Project:
    p = (
        (
            await db.execute(
                select(Project).where(Project.id == project_id, Project.tenant_id == user.tenant_id)
            )
        ).scalar_one_or_none()
        if is_uuid(project_id)
        else None
    )
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    return p


@router.get("/projects/{project_id}/study")
async def get_study(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    p = await _project(project_id, user, db)
    rows = (
        await db.execute(
            select(Form, FormVersion.published_at, func.count(Submission.id))
            .outerjoin(FormVersion, FormVersion.id == Form.current_version_id)
            .outerjoin(
                Submission,
                Submission.form_version_id.in_(
                    select(FormVersion.id)
                    .where(FormVersion.form_id == Form.id)
                    .scalar_subquery()
                    .correlate(Form)
                ),
            )
            .where(Form.project_id == p.id)
            .group_by(Form.id, FormVersion.published_at)
            .order_by(Form.created_at)
        )
    ).all()
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "public_slug": p.public_slug,
        "study": Study.model_construct(
            **{**Study().model_dump(), **(p.study_json or {})}
        ).model_dump(warnings=False),
        "forms": [
            {
                "id": f.id,
                "name": f.name,
                "is_published": pub is not None,
                "count": n,
                "public_token": f.public_token,
                "public": f.public_json or {},
            }
            for f, pub, n in rows
        ],
    }


@router.put("/projects/{project_id}/study")
async def save_study(
    project_id: str, body: Study, user: User = Depends(staff), db: AsyncSession = Depends(get_db)
):
    p = await _project(project_id, user, db)
    p.study_json = body.model_dump()
    await db.commit()
    return {"status": "saved"}


class PublicPage(BaseModel):
    on: bool


@router.put("/projects/{project_id}/public-page")
async def set_public_page(
    project_id: str,
    body: PublicPage,
    user: User = Depends(staff),
    db: AsyncSession = Depends(get_db),
):
    """Turn the study's public page (/s/<slug>) on or off."""
    p = await _project(project_id, user, db)
    if body.on and not p.public_slug:
        base = slug((p.study_json or {}).get("title") or p.name)
        taken = (
            await db.execute(select(Project.id).where(Project.public_slug == base))
        ).scalar_one_or_none()
        p.public_slug = f"{base}-{secrets.token_hex(2)}" if taken else base
    elif not body.on:
        p.public_slug = None
    await db.commit()
    return {"public_slug": p.public_slug}


class PublicForm(BaseModel):
    open: bool
    consent: str = Field("", max_length=10000)
    thanks: str = Field("", max_length=1000)


@router.put("/forms/{form_id}/public")
async def set_public_form(
    form_id: str, body: PublicForm, user: User = Depends(staff), db: AsyncSession = Depends(get_db)
):
    """Open or close the form's public link. Closing keeps the address, so it can be opened again."""
    form, _ = await form_of(form_id, user.tenant_id, db)
    version = (
        (
            await db.execute(select(FormVersion).where(FormVersion.id == form.current_version_id))
        ).scalar_one_or_none()
        if form.current_version_id
        else None
    )
    if body.open and not (version and version.published_at):
        raise HTTPException(status_code=409, detail="Publish the form first")
    if not form.public_token:
        form.public_token = secrets.token_urlsafe(9)
    form.public_json = body.model_dump()
    await db.commit()
    return {"public_token": form.public_token, "public": form.public_json}


@router.get("/templates")
async def list_templates(_: User = Depends(get_current_user)):
    return [
        {k: t[k] for k in ("key", "area", "name", "summary", "based_on")}
        | {
            "questions": sum(
                1
                for f in _all(t["schema"]["fields"])
                if f["type"] not in ("note", "group", "repeat")
            )
        }
        for t in TEMPLATES.values()
    ]


def _all(fields):
    for f in fields:
        yield f
        yield from _all(f.get("fields", []))


@router.get("/templates/{key}")
async def get_template(key: str, _: User = Depends(get_current_user)):
    if key not in TEMPLATES:
        raise HTTPException(status_code=404, detail="Template not found")
    return TEMPLATES[key]


@router.post("/xlsform/import")
async def xlsform_import(file: UploadFile = File(...), _: User = Depends(staff)):
    """Read an ODK / KoboToolbox XLSForm. Saves nothing: returns the form and what to check."""
    content = await file.read(MAX_XLSX + 1)
    if len(content) > MAX_XLSX:
        raise HTTPException(status_code=413, detail="The file is larger than 5 MB")
    try:
        return import_xlsform(content)
    except XLSFormError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.get("/forms/{form_id}/xlsform")
async def xlsform_export(
    form_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)
) -> Response:
    form, _ = await form_of(form_id, user.tenant_id, db)
    v = (
        await db.execute(
            select(FormVersion).where(
                FormVersion.id == (form.draft_version_id or form.current_version_id)
            )
        )
    ).scalar_one()
    return _stream(
        export_xlsform(form.name, form.id, v.version_num, v.schema_json),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        f"{_slug(form.name)}.xlsx",
    )
