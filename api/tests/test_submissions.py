"""
Tests for the bulk submissions endpoint.

Uses AsyncClient + ASGITransport with dependency_overrides to provide a mock DB session.
"""
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.routers.submissions import _process_submission
from app.schemas.submissions import SubmissionCreate

# ---------------------------------------------------------------------------
# Helpers / fixtures
# ---------------------------------------------------------------------------

def make_mock_db():
    """Return a lightweight AsyncMock that mimics an AsyncSession."""
    db = AsyncMock()
    db.flush = AsyncMock()
    db.commit = AsyncMock()
    db.add = MagicMock()
    return db


# ---------------------------------------------------------------------------
# Unit tests for _process_submission (no HTTP layer needed)
# ---------------------------------------------------------------------------

class TestProcessSubmission:
    """Direct unit tests for the _process_submission helper."""

    @pytest.mark.asyncio
    async def test_duplicate_local_uuid_returns_ignored(self):
        """A submission whose local_uuid already exists must be ignored."""
        from app.models.core import Submission

        db = make_mock_db()

        # Simulate existing record found
        existing_submission = MagicMock(spec=Submission)
        existing_submission.id = "server-sub-id-999"
        mock_result = MagicMock()
        mock_result.scalar_one_or_none.return_value = existing_submission
        db.execute = AsyncMock(return_value=mock_result)

        sub = SubmissionCreate(
            form_version_id="fv-001",
            local_uuid="dup-uuid-1234",
            data_json={"name": "Alice"},
        )
        status, id_or_uuid, error = await _process_submission(sub, db)
        assert status == "ignored"
        # On duplicate, _process_submission returns the existing server submission ID
        # so the mobile client can use it for media uploads.
        assert id_or_uuid == "server-sub-id-999"
        assert error is None

    @pytest.mark.asyncio
    async def test_unknown_form_version_returns_error(self):
        """A submission referencing a non-existent form_version_id must error."""
        db = make_mock_db()

        no_result = MagicMock()
        no_result.scalar_one_or_none.return_value = None

        # Both calls return None (idempotency: no dup, then form_version: not found)
        db.execute = AsyncMock(return_value=no_result)

        sub = SubmissionCreate(
            form_version_id="does-not-exist",
            local_uuid=None,
            data_json={"x": 1},
        )
        status, id_or_uuid, error = await _process_submission(sub, db)
        assert status == "error"
        assert "does-not-exist" in (error or "")


# ---------------------------------------------------------------------------
# Integration-style tests for POST /submissions/bulk
# ---------------------------------------------------------------------------
