"""
Tests for §2.6 — Headless API (API key management + /headless/submit).
"""
from unittest.mock import AsyncMock, MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import api_v1, app

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def make_admin_user(tenant_id="tenant-1"):
    user = MagicMock()
    user.id = "user-admin"
    user.tenant_id = tenant_id
    user.role = "admin"
    return user


def make_db():
    db = AsyncMock()
    db.flush = AsyncMock()
    db.commit = AsyncMock()
    db.refresh = AsyncMock()
    db.add = MagicMock()
    return db


# ---------------------------------------------------------------------------
# POST /api-keys — create key
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_create_api_key_returns_plain_key():
    """POST /api-keys/ creates a key and returns the plain text once."""
    from app.auth import get_current_user
    from app.db import get_db
    from app.models.core import ApiKey

    db = make_db()
    key_instance = MagicMock(spec=ApiKey)
    key_instance.id = "key-id-1"
    key_instance.scopes = ["headless:submit"]
    key_instance.created_at = "2026-01-01T00:00:00"

    async def mock_refresh(obj):
        obj.id = key_instance.id
        obj.scopes = key_instance.scopes
        obj.created_at = key_instance.created_at

    db.refresh = mock_refresh
    admin = make_admin_user()

    async def override_db():
        yield db

    api_v1.dependency_overrides[get_db] = override_db
    api_v1.dependency_overrides[get_current_user] = lambda: admin

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post(
            "/api/v1/api-keys/",
            json={"scopes": ["headless:submit"]},
        )

    api_v1.dependency_overrides.clear()

    assert response.status_code == 201
    body = response.json()
    assert "key" in body
    assert len(body["key"]) > 20   # should be a long random token
    assert body["scopes"] == ["headless:submit"]


@pytest.mark.asyncio
async def test_create_api_key_hash_not_in_response():
    """The key hash must never appear in the API response."""
    from app.auth import get_current_user
    from app.db import get_db
    from app.models.core import ApiKey

    db = make_db()
    key_instance = MagicMock(spec=ApiKey)
    key_instance.id = "key-id-2"
    key_instance.scopes = []
    key_instance.created_at = "2026-01-01T00:00:00"

    async def mock_refresh(obj):
        obj.id = key_instance.id
        obj.scopes = key_instance.scopes
        obj.created_at = key_instance.created_at

    db.refresh = mock_refresh
    admin = make_admin_user()

    async def override_db():
        yield db

    api_v1.dependency_overrides[get_db] = override_db
    api_v1.dependency_overrides[get_current_user] = lambda: admin

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post("/api/v1/api-keys/", json={})

    api_v1.dependency_overrides.clear()

    body = response.json()
    assert "key_hash" not in body
    assert "hash" not in body


# ---------------------------------------------------------------------------
# DELETE /api-keys/{id} — revoke
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_revoke_api_key_sets_revoked_true():
    """DELETE /api-keys/{id} sets api_key.revoked = True."""
    from app.auth import get_current_user
    from app.db import get_db
    from app.models.core import ApiKey

    db = make_db()
    existing_key = MagicMock(spec=ApiKey)
    existing_key.id = "key-abc"
    existing_key.revoked = False

    result = MagicMock()
    result.scalar_one_or_none.return_value = existing_key
    db.execute = AsyncMock(return_value=result)

    admin = make_admin_user()

    async def override_db():
        yield db

    api_v1.dependency_overrides[get_db] = override_db
    api_v1.dependency_overrides[get_current_user] = lambda: admin

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.delete("/api/v1/api-keys/key-abc")

    api_v1.dependency_overrides.clear()

    assert response.status_code == 204
    assert existing_key.revoked is True


@pytest.mark.asyncio
async def test_revoke_nonexistent_key_returns_404():
    from app.auth import get_current_user
    from app.db import get_db

    db = make_db()
    result = MagicMock()
    result.scalar_one_or_none.return_value = None
    db.execute = AsyncMock(return_value=result)

    admin = make_admin_user()

    async def override_db():
        yield db

    api_v1.dependency_overrides[get_db] = override_db
    api_v1.dependency_overrides[get_current_user] = lambda: admin

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.delete("/api/v1/api-keys/ghost-key")

    api_v1.dependency_overrides.clear()
    assert response.status_code == 404


# ---------------------------------------------------------------------------
# POST /headless/submit — submit with API key auth
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_headless_submit_form_not_found_returns_404():
    from app.auth import get_api_key_auth
    from app.db import get_db
    from app.models.core import ApiKey

    db = make_db()
    api_key = MagicMock(spec=ApiKey)
    api_key.tenant_id = "tenant-1"

    async def mock_execute(stmt):
        r = MagicMock()
        # Only one execute call: form lookup (no local_uuid, idempotency check skipped)
        r.first.return_value = None  # form not found
        return r

    db.execute = mock_execute

    async def override_db():
        yield db

    api_v1.dependency_overrides[get_db] = override_db
    api_v1.dependency_overrides[get_api_key_auth] = lambda: api_key

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post(
            "/api/v1/headless/submit",
            json={"form_id": "ghost-form", "data_json": {}},
        )

    api_v1.dependency_overrides.clear()
    assert response.status_code == 404


# ---------------------------------------------------------------------------
# get_api_key_auth dependency
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_get_api_key_auth_invalid_key_returns_401():
    """An invalid/missing X-API-Key header causes 401 on any headless endpoint."""
    from app.db import get_db

    db = make_db()
    result = MagicMock()
    result.scalar_one_or_none.return_value = None  # key not found in DB
    db.execute = AsyncMock(return_value=result)

    async def override_db():
        yield db

    api_v1.dependency_overrides[get_db] = override_db
    # Don't override get_api_key_auth — let it run for real

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post(
            "/api/v1/headless/submit",
            json={"form_id": "f", "data_json": {}},
            headers={"X-API-Key": "definitely-wrong-key"},
        )

    api_v1.dependency_overrides.clear()
    assert response.status_code == 401
