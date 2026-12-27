import logging
import subprocess
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.db import AsyncSessionLocal
from app.routers import (
    analysis,
    api_keys,
    auth,
    export,
    forms,
    headless,
    health,
    media,
    mobile,
    projects,
    public,
    studies,
    submissions,
    users,
    webhooks,
)
from app.routers import settings as settings_router

logging.basicConfig(
    level=logging.INFO,
    format='{"time": "%(asctime)s", "level": "%(levelname)s", "message": "%(message)s"}',
)
logger = logging.getLogger("questbee")

app = FastAPI(
    title="Questbee API",
    version="2.0.0",
    docs_url="/docs" if not settings.mcp_enabled else None,
    redoc_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    # Also accept the dashboard opened from another computer on the home/office
    # network (http://192.168.x.x:3000, 10.x, 172.16-31.x, *.local), so nobody
    # has to edit ALLOWED_ORIGINS just to use the dashboard from a second machine.
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|[a-z0-9-]+\.local)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


@app.middleware("http")
async def log_requests(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - start) * 1000)
    logger.info(
        '{"method": "%s", "path": "%s", "status": %d, "duration_ms": %d}',
        request.method,
        request.url.path,
        response.status_code,
        duration_ms,
    )
    return response


api_v1 = FastAPI(title="Questbee API v1")


@api_v1.exception_handler(Exception)
async def log_unhandled(request: Request, exc: Exception):
    # Without this, a crash inside /api/v1 became a bare 500 with nothing in the logs.
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse({"detail": "Something went wrong on the server. The error is in the API log."}, status_code=500)

api_v1.include_router(health.router, tags=["health"])
api_v1.include_router(auth.router, prefix="/auth", tags=["auth"])
api_v1.include_router(projects.router, prefix="/projects", tags=["projects"])
api_v1.include_router(forms.router, prefix="/forms", tags=["forms"])
api_v1.include_router(mobile.router, prefix="/mobile", tags=["mobile"])
api_v1.include_router(export.router, prefix="/submissions/export", tags=["export"])
api_v1.include_router(submissions.router, prefix="/submissions", tags=["submissions"])
api_v1.include_router(analysis.router, tags=["review and results"])
api_v1.include_router(studies.router, tags=["studies"])
api_v1.include_router(public.router, prefix="/public", tags=["public"])
api_v1.include_router(users.router, prefix="/users", tags=["users"])
api_v1.include_router(settings_router.router, prefix="/settings", tags=["settings"])
api_v1.include_router(api_keys.router, prefix="/api-keys", tags=["api-keys"])
api_v1.include_router(headless.router, prefix="/headless", tags=["headless"])
api_v1.include_router(media.router, prefix="/media", tags=["media"])
api_v1.include_router(webhooks.router, tags=["webhooks"])

app.mount("/api/v1", api_v1)


@app.on_event("startup")
async def startup():
    # Run migrations
    try:
        subprocess.run(["alembic", "upgrade", "head"], check=True, cwd="/app", capture_output=True)
        logger.info("Migrations applied")
    except Exception as e:
        # Say why: a half-migrated database fails later in ways that are hard to trace back.
        logger.error("Migrations failed: %s\n%s", e, (getattr(e, "stderr", b"") or b"").decode(errors="replace")[-3000:])
    # Seed admin user
    async with AsyncSessionLocal() as db:
        from app.seed import seed_admin
        await seed_admin(db)
