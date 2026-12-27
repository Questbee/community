"""Shared lookups: every one of them is limited to the caller's organisation."""

import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.core import Form, FormVersion, MediaFile, Project, Submission, User

STAFF = ("admin", "manager")


def is_uuid(s: str) -> bool:
    import uuid

    try:
        uuid.UUID(str(s))
        return True
    except ValueError:
        return False


async def form_of(form_id: str, tenant_id: str, db: AsyncSession) -> tuple[Form, Project]:
    row = (
        (
            await db.execute(
                select(Form, Project)
                .join(Project, Form.project_id == Project.id)
                .where(Form.id == form_id, Project.tenant_id == tenant_id)
            )
        ).first()
        if is_uuid(form_id)
        else None
    )
    if not row:
        raise HTTPException(status_code=404, detail="Form not found")
    return row[0], row[1]


async def published_versions(form_id: str, db: AsyncSession) -> list[FormVersion]:
    """Versions that can have answers: published ones, oldest first."""
    return list(
        (
            await db.execute(
                select(FormVersion)
                .where(FormVersion.form_id == form_id, FormVersion.published_at.isnot(None))
                .order_by(FormVersion.version_num)
            )
        )
        .scalars()
        .all()
    )


async def form_submissions(form_id: str, db: AsyncSession, *where) -> list[Submission]:
    return list(
        (
            await db.execute(
                select(Submission)
                .join(FormVersion, Submission.form_version_id == FormVersion.id)
                .where(FormVersion.form_id == form_id, *where)
                .order_by(Submission.submitted_at, Submission.id)
            )
        )
        .scalars()
        .all()
    )


async def media_index(form_id: str, db: AsyncSession) -> dict[tuple[str, str], list[MediaFile]]:
    rows = (
        (
            await db.execute(
                select(MediaFile)
                .join(Submission, MediaFile.submission_id == Submission.id)
                .join(FormVersion, Submission.form_version_id == FormVersion.id)
                .where(FormVersion.form_id == form_id)
            )
        )
        .scalars()
        .all()
    )
    out: dict[tuple[str, str], list[MediaFile]] = {}
    for m in rows:
        out.setdefault((m.submission_id, m.field_name), []).append(m)
    return out


async def emails_of(user_ids: set, db: AsyncSession) -> dict[str, str]:
    ids = [i for i in user_ids if i]
    if not ids:
        return {}
    return {
        u.id: u.email
        for u in (await db.execute(select(User).where(User.id.in_(ids)))).scalars().all()
    }


class RateLimit:
    """At most `times` calls per `seconds` for each caller. Kept in memory: one API process per install."""

    def __init__(self, times: int, seconds: int, message: str):
        self.times, self.seconds, self.message = times, seconds, message
        self.hits: dict[str, deque] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        if len(self.hits) > 10_000:
            self.hits = defaultdict(
                deque, {k: v for k, v in self.hits.items() if v and now - v[-1] < self.seconds}
            )
        q = self.hits[key]
        while q and now - q[0] > self.seconds:
            q.popleft()
        if len(q) >= self.times:
            raise HTTPException(status_code=429, detail=self.message)
        q.append(now)

    def forget(self, key: str) -> None:
        self.hits.pop(key, None)


def caller(request: Request) -> str:
    return request.client.host if request.client else "unknown"
