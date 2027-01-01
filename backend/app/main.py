"""App factory. Routers are thin; see services/ for logic and repositories/ for SQL."""

import asyncio
import contextlib
import re
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.requests import ClientDisconnect

from app import worker
from app.api.files import MULTIPART_OVERHEAD
from app.api.routes import (
    account,
    activity,
    api_keys,
    assets,
    auth,
    brief_templates,
    capabilities,
    clients,
    collections,
    commercial,
    deleted,
    deliveries,
    extensions,
    folders,
    health,
    integrations,
    invitations,
    jobs,
    links,
    live,
    members,
    metrics,
    mfa,
    org_projects,
    organisations,
    play,
    presets,
    procedures,
    project_comments,
    projects,
    publications,
    push,
    relay,
    requests,
    resources,
    reviews,
    search,
    security,
    share,
    share_links,
    signed_files,
    snapshots,
    sso,
    teams,
    uploads,
    webhooks,
    workspaces,
)
from app.api.v1 import routes as v1_routes
from app.core.body_limit import BodyLimit
from app.core.config import Settings, get_settings
from app.core.error_reports import ErrorReports
from app.core.errors import error_body, register_error_handlers
from app.core.logging import configure_logging, get_logger, safe_path
from app.core.metrics import Metrics
from app.core.openapi import AUTHED_ERRORS, COMMON_ERRORS, unique_id
from app.core.rate_limit import SlidingWindowLimiter
from app.core.security import CSRF_HEADER
from app.db.session import create_engine, create_rate_engine, create_session_factory
from app.services import upload_service
from app.services.live import Hub
from app.storage import create_storage

_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
# Multipart uploads have their own, larger limit (enforced again while streaming).
_UPLOAD_PATH_RE = re.compile(
    r"^/(projects/[^/]+/(assets|publication)|orgs/[^/]+/(resources|requests/[^/]+/attachments"
    r"|deliveries/[^/]+/items)|v1/resources)$"
)
_PART_PATH_RE = re.compile(r"^/orgs/[^/]+/uploads/[^/]+/parts/\d{1,5}$")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.app_env)
    engine = create_engine(settings.database_url)  # lazy: no connection until first use

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        get_logger().info("startup", env=settings.app_env)
        task = None
        if settings.run_worker:  # dev convenience; production runs `python -m app.worker`
            task = asyncio.create_task(worker.run_forever(settings, app.state.session_factory))
        yield
        await app.state.live.close()
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        await app.state.errors.finished()
        await engine.dispose()
        await app.state.rate_engine.dispose()

    app = FastAPI(
        title="Rune API",
        version="0.1.0",
        lifespan=lifespan,
        generate_unique_id_function=unique_id,
    )
    app.state.settings = settings
    app.state.engine = engine
    app.state.rate_engine = create_rate_engine(settings.database_url)
    app.state.session_factory = create_session_factory(engine)
    app.state.live = Hub(engine, app.state.session_factory)
    app.state.limiter = SlidingWindowLimiter()
    app.state.metrics = Metrics()
    app.state.errors = ErrorReports(settings.error_report_dsn)
    app.state.storage = create_storage(settings)

    register_error_handlers(app)

    def body_limit(method: str, path: str) -> int:
        if method == "POST" and _UPLOAD_PATH_RE.match(path):
            return settings.max_upload_bytes + MULTIPART_OVERHEAD
        if method == "PUT" and _PART_PATH_RE.match(path):
            return upload_service.PART_BYTES
        return settings.max_document_bytes + 1_048_576

    @app.middleware("http")
    async def request_context(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        incoming = request.headers.get("x-request-id", "")
        request_id = incoming if _REQUEST_ID_RE.match(incoming) else uuid.uuid4().hex
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=request_id)
        start = time.perf_counter()
        shared = request.url.path.startswith(("/share/", "/play/"))
        try:
            declared = request.headers.get("content-length", "")
            if request.headers.get("host", "").lower() == settings.publish_host:
                # The API never answers as the publishing origin (ADR-0029).
                response: Response = JSONResponse(
                    error_body("not_found", "Not found"), status_code=404
                )
            elif declared.isdigit() and int(declared) > body_limit(
                request.method, request.url.path
            ):
                response = JSONResponse(
                    error_body("payload_too_large", "Request body too large"), status_code=413
                )
            else:
                response = await call_next(request)
        except ClientDisconnect:  # also how an over-long body is cut off
            response = JSONResponse(
                error_body("client_disconnected", "The request was not received"), status_code=400
            )
        except Exception as exc:
            get_logger().error(
                "unhandled_exception",
                path=safe_path(request.url.path),
                error_type=type(exc).__name__,
                exc_info=exc,
            )
            pattern = getattr(request.scope.get("route"), "path", "unmatched")
            app.state.errors.tell(exc, f"{request.method} {pattern}")
            response = JSONResponse(
                error_body("internal_error", "Internal server error"), status_code=500
            )
        response.headers["X-Request-ID"] = request_id
        if shared:
            response.headers["Referrer-Policy"] = "no-referrer"
            response.headers["Cache-Control"] = "no-store"
        route = getattr(request.scope.get("route"), "path", "unmatched")
        app.state.metrics.observe(
            request.method, route, response.status_code, time.perf_counter() - start
        )
        get_logger().info(
            "request",
            method=request.method,
            path=safe_path(request.url.path),
            status=response.status_code,
            duration_ms=round((time.perf_counter() - start) * 1000, 1),
        )
        return response

    app.add_middleware(BodyLimit, limit_for=body_limit)
    # Added last => outermost, so CORS headers also appear on error responses and preflights.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Content-Type",
            "Authorization",
            CSRF_HEADER,
            "X-Request-ID",
            "X-Share-Passcode",
            "Idempotency-Key",
        ],
        expose_headers=[
            "X-Request-ID",
            "Retry-After",
            "X-RateLimit-Limit",
            "X-RateLimit-Remaining",
            "X-RateLimit-Reset",
        ],
    )

    app.include_router(health.router)
    app.include_router(auth.router, responses=COMMON_ERRORS)
    app.include_router(projects.router, responses=AUTHED_ERRORS)
    app.include_router(snapshots.router, responses=AUTHED_ERRORS)
    for module in (
        account,
        activity,
        api_keys,
        assets,
        brief_templates,
        clients,
        collections,
        commercial,
        deleted,
        deliveries,
        extensions,
        folders,
        integrations,
        invitations,
        jobs,
        links,
        live,
        members,
        mfa,
        org_projects,
        organisations,
        presets,
        procedures,
        project_comments,
        publications,
        push,
        relay,
        requests,
        resources,
        reviews,
        search,
        security,
        share_links,
        sso,
        teams,
        uploads,
        webhooks,
        workspaces,
    ):
        app.include_router(module.router, responses=AUTHED_ERRORS)
    app.include_router(v1_routes.router, responses=AUTHED_ERRORS)
    app.include_router(share.router, responses=COMMON_ERRORS)
    app.include_router(play.router, responses=COMMON_ERRORS)
    app.include_router(signed_files.router, responses=COMMON_ERRORS)
    app.include_router(capabilities.router)
    app.include_router(metrics.router)
    return app


def app_from_env() -> FastAPI:
    """uvicorn entrypoint: `uvicorn app.main:app_from_env --factory`."""
    return create_app()
