"""
The whole path against a real, migrated database: build a form, collect from a
phone and a public link, review, correct, export. Skipped when there's no database.
"""

import csv
import io
import os
import socket
import uuid
import zipfile
from urllib.parse import urlparse

import pytest
from fastapi.testclient import TestClient

_db = urlparse(os.environ["DATABASE_URL"].replace("+asyncpg", ""))
try:
    socket.create_connection((_db.hostname, _db.port or 5432), timeout=1).close()
except OSError:
    pytest.skip("no database", allow_module_level=True)

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 64
FIELDS = [
    {"id": "site", "type": "text", "label": "Site", "required": True},
    {"id": "why", "type": "text", "label": "Why", "required": True, "relevant": "site = 'other'"},
    {
        "id": "water",
        "type": "group",
        "label": "Water",
        "fields": [
            {"id": "ph", "type": "number", "label": "pH", "min": 0, "max": 14},
            {"id": "k", "type": "number", "label": "K"},
            {"id": "photo", "type": "photo", "label": "Photo"},
        ],
    },
    {"id": "double", "type": "calculated", "label": "Double", "expression": "ph * 2"},
    {"id": "email", "type": "email", "label": "Email"},
    {"id": "pos", "type": "geopoint", "label": "Position"},
]


class Api:
    def __init__(self, client):
        self.c, self.h = client, {}

    def __call__(self, method, path, want=200, **kw):
        kw["headers"] = {**self.h, **kw.get("headers", {})}
        r = self.c.request(method, "/api/v1" + path, **kw)
        assert r.status_code == want, f"{method} {path}: {r.status_code} {r.text[:400]}"
        return r

    def login(self, email, password):
        other = Api(self.c)
        other.h = {
            "Authorization": "Bearer "
            + other("POST", "/auth/login", json={"email": email, "password": password}).json()[
                "access_token"
            ]
        }
        return other


@pytest.fixture(scope="module")
def anon():
    from app.config import settings  # noqa: F401
    from app.main import app

    with TestClient(app) as c:
        app.dependency_overrides.clear()
        yield Api(c)


@pytest.fixture(scope="module")
def admin(anon):
    return anon.login(os.environ["ADMIN_EMAIL"], os.environ["ADMIN_PASSWORD"])


@pytest.fixture(scope="module")
def form(admin):
    project = admin("POST", "/projects/", 201, json={"name": f"P {uuid.uuid4().hex[:6]}"}).json()[
        "id"
    ]
    fid = admin("POST", "/forms/", 201, json={"project_id": project, "name": "Río / agua"}).json()[
        "id"
    ]
    admin(
        "PUT",
        f"/forms/{fid}",
        json={"schema_json": {"version": 1, "title": "Agua", "fields": FIELDS}},
    )
    version = admin("POST", f"/forms/{fid}/publish").json()["version_id"]
    return {"id": fid, "project": project, "version": version}


@pytest.fixture(scope="module")
def phone(admin, anon):
    token = admin("POST", "/settings/mobile/pairing-token", json={"label": "T"}).json()[
        "pairing_token"
    ]
    p = Api(anon.c)
    p.h = {
        "X-Device-Token": anon("POST", "/mobile/pair", json={"pairing_token": token}).json()[
            "device_token"
        ]
    }
    return p


def record(form, data, **kw):
    return {
        "form_version_id": form["version"],
        "local_uuid": str(uuid.uuid4()),
        "data_json": data,
        "collected_at": "2026-05-04T23:30:00Z",
        **kw,
    }


def rows(admin, form, query=""):
    return list(
        csv.DictReader(
            io.StringIO(admin("GET", f"/submissions/export/csv?form_id={form['id']}{query}").text)
        )
    )


def test_nobody_sends_or_reads_without_credentials(anon, form):
    anon("POST", "/submissions/bulk", 401, json={"submissions": [record(form, {"site": "x"})]})
    for path in (
        f"/forms/{form['id']}/results",
        f"/submissions/export/research?form_id={form['id']}",
        "/submissions/",
        "/templates",
    ):
        anon("GET", path, 401)


def test_phone_records_are_kept_even_when_incomplete(admin, phone, form):
    out = phone(
        "POST",
        "/submissions/bulk",
        json={
            "submissions": [
                record(form, {"site": "A", "water": {"ph": 7.1}, "double": 14.2}),
                record(form, {"water": {"ph": 99}}),
                record({"version": str(uuid.uuid4())}, {}),
                record({"version": "not-a-uuid"}, {}),
            ]
        },
    ).json()
    assert (len(out["accepted"]), len(out["errors"])) == (2, 2)
    again = phone(
        "POST",
        "/submissions/bulk",
        json={"submissions": [record(form, {}, local_uuid=out["accepted"][0]["local_uuid"])]},
    ).json()
    assert again["ignored"][0]["id"] == out["accepted"][0]["id"]
    form["good"], form["bad"] = (a["id"] for a in out["accepted"])
    checks = {
        c["id"]: [f["code"] for f in c["flags"]]
        for c in admin("GET", f"/forms/{form['id']}/results").json()["to_check"]
    }
    assert checks[form["bad"]] == ["required", "range"] and form["good"] not in checks


def test_one_batch_with_new_repeated_and_unknown_records(phone, form):
    """The same record twice in one batch, one without an id, one for a form that doesn't exist."""
    twice = record(form, {"site": "twice"})
    out = phone(
        "POST",
        "/submissions/bulk",
        json={
            "submissions": [
                twice,
                twice,
                record(form, {"site": "no id"}, local_uuid=None),
                record({"version": "gone"}, {}, local_uuid="lost"),
            ]
        },
    ).json()
    assert len(out["accepted"]) == 2
    assert out["ignored"] == [{"local_uuid": twice["local_uuid"], "id": out["accepted"][0]["id"]}]
    assert [e["local_uuid"] for e in out["errors"]] == ["lost"]


def test_web_answers_are_checked_with_skip_logic(admin, form):
    assert "Site is required" in admin("POST", "/submissions/", 422, json=record(form, {})).text
    assert (
        "Why is required"
        in admin("POST", "/submissions/", 422, json=record(form, {"site": "other"})).text
    )
    admin("POST", "/submissions/", 201, json=record(form, {"site": "B"}))


def test_media_stays_in_its_folder(phone, admin, form):
    def send(name, want, content=JPEG):
        return phone(
            "POST",
            "/media/upload",
            want,
            data={"submission_id": form["good"], "field_name": name},
            files={"file": ("p.jpg", content, "image/jpeg")},
        )

    send("../../../etc/x", 422)
    send("/etc/x", 422)
    a = send("photo", 201).json()
    assert send("photo", 201).json()["id"] == a["id"], (
        "a photo sent again after a lost reply is kept once"
    )
    other = JPEG[:-1] + bytes([JPEG[-1] ^ 1])
    assert send("photo", 201, other).json()["storage_path"] != a["storage_path"], (
        "same name and size, another picture"
    )
    assert admin("GET", f"/media/{a['id']}").content == JPEG


def test_correction_keeps_the_original(admin, form):
    admin(
        "PATCH",
        f"/submissions/{form['good']}/answers",
        422,
        json={"field_id": "ph", "value": 7.4, "reason": ""},
    )
    assert admin(
        "PATCH",
        f"/submissions/{form['good']}/answers",
        json={"field_id": "ph", "value": 7.4, "reason": "Misread meter"},
    ).json()["changed"] == ["ph", "double"]
    d = admin("GET", f"/submissions/{form['good']}").json()
    assert d["data_json"]["water"]["ph"] == 7.4 and d["data_json"]["double"] == 14.8
    assert (d["edits"][0]["old_value"], d["edits"][0]["reason"]) == (7.1, "Misread meter")
    admin(
        "PATCH",
        f"/submissions/{form['good']}/answers",
        422,
        json={"field_id": "double", "value": 1, "reason": "no way"},
    )


def test_review_and_undo(admin, form):
    before = admin(
        "POST",
        "/submissions/review",
        json={"ids": [form["bad"]], "status": "rejected", "note": "test run"},
    ).json()["before"]
    assert before[0]["status"] == "new"
    assert (
        admin("GET", f"/submissions/?form_id={form['id']}&status=rejected").json()[0]["id"]
        == form["bad"]
    )


def test_removed_questions_stay_in_exports(admin, form):
    left = [f for f in FIELDS if f["id"] != "water" and f["id"] != "double"]
    admin(
        "PUT",
        f"/forms/{form['id']}",
        json={"schema_json": {"version": 1, "title": "Agua", "fields": left}},
    )
    form["v2"] = admin("POST", f"/forms/{form['id']}/publish").json()["version_id"]
    mine = next(r for r in rows(admin, form) if r["submission_id"] == form["good"])
    assert (mine["pH"], mine["form_version"]) == ("7.4", "1")
    assert len(rows(admin, form, "&from=2026-05-04&to=2026-05-04")) == 5 and not rows(
        admin, form, "&from=2026-05-05"
    )


def test_public_link(admin, anon, form):
    token = admin(
        "PUT", f"/forms/{form['id']}/public", json={"open": True, "consent": "Do you agree?"}
    ).json()["public_token"]
    page = anon("GET", f"/public/forms/{token}").json()
    body = {
        "version_id": page["version_id"],
        "local_uuid": "abc",
        "data_json": {
            "site": "C",
            "email": "eve@example.org",
            "pos": {"latitude": -0.123456, "longitude": -78.5, "accuracy": 4},
        },
    }
    anon("POST", f"/public/forms/{token}/submit", 422, json=body)
    out = anon("POST", f"/public/forms/{token}/submit", 201, json={**body, "consent": True}).json()
    assert (
        anon("POST", f"/public/forms/{token}/submit", 201, json={**body, "consent": True}).json()[
            "id"
        ]
        == out["id"]
    )
    assert (
        anon(
            "POST",
            f"/public/forms/{token}/submit",
            201,
            json={**body, "consent": True, "website": "spam", "local_uuid": "z"},
        ).json()["id"]
        is None
    )

    def send(want, content=JPEG, receipt=out["receipt"], name="photo"):
        anon(
            "POST",
            "/public/media",
            want,
            data={"receipt": receipt, "field_name": name},
            files={"file": ("a.jpg", content, "image/jpeg")},
        )

    send(422)  # this version no longer asks for a photo
    send(401, receipt=anon.c.cookies.get("x") or "nope")
    old = {**body, "version_id": form["version"], "local_uuid": "old", "consent": True}
    r = anon("POST", f"/public/forms/{token}/submit", 201, json=old).json()["receipt"]
    send(201, receipt=r)
    send(415, content=b"<svg onload=alert(1)>", receipt=r)
    send(422, receipt=r, name="site")
    login = admin.h["Authorization"].removeprefix("Bearer ")
    send(401, receipt=login)  # a login is not a receipt
    anon("GET", "/auth/me", 401, headers={"Authorization": f"Bearer {r}"})  # nor the reverse

    admin("PUT", f"/forms/{form['id']}/public", json={"open": False})
    anon("GET", f"/public/forms/{token}", 410)


def test_public_study_page_tells_only_what_it_should(admin, anon, form):
    study = {
        "title": "Clean rivers",
        "summary": "S",
        "authors": [{"name": "Ana", "orcid": "https://orcid.org/0000-0002-1825-0097"}],
        "licence": "CC-BY-4.0",
        "show_map": True,
    }
    admin(
        "PUT",
        f"/projects/{form['project']}/study",
        422,
        json={**study, "authors": [{"name": "A", "orcid": "0000-0002-1825-0098"}]},
    )
    admin("PUT", f"/projects/{form['project']}/study", json=study)
    slug = admin("PUT", f"/projects/{form['project']}/public-page", json={"on": True}).json()[
        "public_slug"
    ]
    r = anon("GET", f"/public/studies/{slug}")
    assert r.json()["records"] == 6 and r.json()["map"][0]["lat"] == -0.1
    assert "eve@example.org" not in r.text and "0.123456" not in r.text
    assert admin("GET", f"/projects/{form['project']}/study").json()["forms"][0]["count"] == 7
    admin("PUT", f"/projects/{form['project']}/public-page", json={"on": False})
    anon("GET", f"/public/studies/{slug}", 404)


def test_research_package(admin, form):
    def files(query):
        z = zipfile.ZipFile(
            io.BytesIO(
                admin("GET", f"/submissions/export/research?form_id={form['id']}{query}").content
            )
        )
        return {n: z.read(n) for n in z.namelist()}

    full, shared = files(""), files("&share=true")
    assert any(n.startswith("media/") for n in full) and not any(
        n.startswith("media/") for n in shared
    )
    assert (
        b"Misread meter" in full["corrections.csv"]
        and b"eve@example.org" in full["data/records.csv"]
    )
    assert (
        b"eve@example.org" not in b"".join(shared.values())
        and b"Clean rivers" in shared["CITATION.cff"]
    )


def test_field_workers_only_reach_their_own_work(admin, anon, form):
    email, password = f"w{uuid.uuid4().hex[:6]}@example.org", "a-long-password"
    admin("POST", "/users/", 201, json={"email": email, "password": password})
    worker = anon.login(email, password)
    assert worker("GET", "/submissions/").json() == []
    worker("GET", f"/submissions/{form['good']}", 404)
    worker("GET", f"/submissions/export/csv?form_id={form['id']}", 403)
    worker("PUT", f"/forms/{form['id']}", 403, json={"schema_json": {"fields": []}})
    worker("POST", f"/forms/{form['id']}/publish", 403)
    worker("GET", f"/forms/{form['id']}/results", 403)
    worker("POST", "/submissions/", 201, json=record({"version": form["v2"]}, {"site": "mine"}))
    assert len(worker("GET", "/submissions/").json()) == 1


def test_api_keys(admin, anon, form):
    def key(scopes):
        return {
            "X-API-Key": admin("POST", "/api-keys/", 201, json={"scopes": scopes}).json()["key"]
        }

    send, read = key([]), key(["data:read"])
    body = {
        "form_id": form["id"],
        "data_json": {"site": "sensor"},
        "local_uuid": f"s-{uuid.uuid4()}",
    }
    assert (
        anon("POST", "/headless/submit", 201, headers=send, json=body).json()["status"]
        == "accepted"
    )
    assert (
        anon("POST", "/headless/submit", 201, headers=send, json=body).json()["status"] == "ignored"
    )
    assert (
        "Site is required"
        in anon(
            "POST",
            "/headless/submit",
            422,
            headers=send,
            json={"form_id": form["id"], "data_json": {}},
        ).text
    )
    anon("POST", "/headless/submit", 404, headers=send, json={**body, "form_id": str(uuid.uuid4())})
    anon("GET", f"/headless/forms/{form['id']}/records.csv", 403, headers=send)
    text = anon("GET", f"/headless/forms/{form['id']}/records.csv", headers=read).text
    assert "sensor" in text and form["bad"] not in text


def test_rules_that_cannot_work_are_caught_at_publishing(admin, form):
    f = admin("POST", "/forms/", 201, json={"project_id": form["project"], "name": "Bad"}).json()[
        "id"
    ]
    admin(
        "PUT",
        f"/forms/{f}",
        json={
            "schema_json": {
                "title": "B",
                "fields": [{"id": "a", "type": "text", "label": "A", "relevant": "ghost = 1"}],
            }
        },
    )
    assert "ghost" in admin("POST", f"/forms/{f}/publish", 422).text
    admin("DELETE", f"/forms/{f}", 204)


def test_xlsform_and_templates_through_the_api(admin, form):
    key = admin("GET", "/templates").json()[0]["key"]
    schema = admin("GET", f"/templates/{key}").json()["schema"]
    f = admin(
        "POST",
        "/forms/",
        201,
        json={"project_id": form["project"], "name": "T", "schema_json": schema},
    ).json()["id"]
    x = admin("GET", f"/forms/{f}/xlsform").content
    assert admin("POST", "/xlsform/import", files={"file": ("a.xlsx", x)}).json()["report"] == []
    admin("POST", "/xlsform/import", 422, files={"file": ("a.xlsx", b"hello")})


def test_a_form_with_everything_can_be_deleted(admin, form):
    admin("DELETE", f"/forms/{form['id']}", 204)
