"""The publishing server: a second origin that only serves published websites (ADR-0029), takes
what their contact forms send and counts page views where that is switched on (ADR-0035).

`uvicorn app.publishing:app_from_env --factory`. It has no sign-in, reads no cookie of the API,
answers only for the host in PUBLISH_URL and keeps no access log.
"""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from html import escape

from fastapi import FastAPI, Request, Response
from fastapi.responses import (
    HTMLResponse,
    PlainTextResponse,
    RedirectResponse,
    StreamingResponse,
)

from app.api.deps import SessionDep, StorageDep, client_ip
from app.api.files import wanted_range
from app.core.body_limit import BodyLimit
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.logging import configure_logging, get_logger
from app.core.rate_limit import SlidingWindowLimiter
from app.db.session import create_engine, create_rate_engine, create_session_factory
from app.models import Publication
from app.services import published_service, rate_service, site_forms, visitor_service
from app.services.publication_service import NAME
from app.storage import create_storage

FORM_BYTES = 16 * 1024
# A form of a published page: 12 fields, up to 5000 characters each, percent-encoded.
MESSAGE_BYTES = 128 * 1024
BODY_SECONDS = 10
SENDS_A_MINUTE = 5
SITE_SENDS_A_MINUTE = 30
COOKIE = "rune_site"

# Nothing is loaded from anywhere else, and the only scripts are the server's own files.
SITE_CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data:; font-src 'self' data:; media-src 'self'; "
    "form-action 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"
)
# A page the server wrote a form into may send it to this origin, and nowhere else.
SITE_FORM_CSP = SITE_CSP.replace("form-action 'none'", "form-action 'self'")
# The server's own password and report pages: a form, no script.
FORM_CSP = (
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; "
    "frame-ancestors 'none'"
)
HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
}


def _page(title: str, body: str, status: int, headers: dict[str, str] | None = None) -> Response:
    html = (
        '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<meta name="robots" content="noindex">'
        f"<title>{escape(title)}</title><style>"
        ":root{color-scheme:light dark}body{font:15px/1.5 system-ui,sans-serif;margin:0;"
        "min-height:100vh;display:grid;place-content:center;padding:24px}"
        "h1{font-size:20px;margin:0 0 16px}form{display:grid;gap:12px;width:min(320px,80vw)}"
        "input,textarea,button{font:inherit;padding:8px 10px;border-radius:8px;"
        "border:1px solid GrayText;background:Canvas;color:CanvasText}"
        "button{cursor:pointer}p{margin:12px 0 0}label{display:grid;gap:4px}"
        "label.rfc{display:flex;gap:8px;align-items:center}p[role=alert]{margin:0 0 12px}"
        "</style></head>"
        f"<body><main><h1>{escape(title)}</h1>{body}</main></body></html>\n"
    )
    return HTMLResponse(
        html,
        status,
        headers={
            "Content-Security-Policy": FORM_CSP,
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex, nofollow",
            **(headers or {}),
        },
    )


def _not_found(clear: bool = False) -> Response:
    # A site that was taken off should not live on in this browser's cache either.
    return _page("Not found", "", 404, {"Clear-Site-Data": '"cache"'} if clear else None)


def _password_page(name: str, wrong: bool = False) -> Response:
    note = '<p role="alert">That password is not correct</p>' if wrong else ""
    return _page(
        "Password",
        f'<form method="post" action="/{escape(name)}/_unlock">'
        '<input type="password" name="password" aria-label="Password" maxlength="128" '
        'required autofocus><button type="submit">Open</button></form>' + note,
        401,
    )


def _report_page(site: str, message: str = "", status: int = 200) -> Response:
    if message and status == 200:
        return _page(message, "", 200)
    note = f'<p role="alert">{escape(message)}</p>' if message else ""
    return _page(
        "Report a page",
        '<form method="post" action="/_report">'
        f'<input name="site" aria-label="Address" placeholder="Address" value="{escape(site)}" '
        'maxlength="200" required>'
        '<textarea name="reason" aria-label="What is wrong" placeholder="What is wrong" '
        'rows="5" maxlength="1000" required></textarea>'
        '<button type="submit">Send</button></form>' + note,
        status,
    )


def _site_name(value: str) -> str:
    """From a name or a whole address."""
    path = value.strip().split("://")[-1]
    parts = [p for p in path.split("?")[0].split("/") if p]
    if "://" in value or (len(parts) > 1 and ("." in parts[0] or ":" in parts[0])):
        parts = parts[1:]
    return parts[0].lower() if parts else ""


class SlowBody(Exception):
    """What a visitor sends did not arrive in time."""


async def _form(request: Request, session: SessionDep) -> dict[str, str]:
    await session.commit()  # no connection is held while the visitor sends
    try:
        async with asyncio.timeout(BODY_SECONDS):
            return site_forms.parse_body(await request.body())
    except TimeoutError as exc:
        raise SlowBody from exc


async def _limited(request: Request, key: str, limit: int) -> int:
    """Seconds to wait, or 0."""
    state = request.app.state
    if not state.settings.rate_limit_enabled:
        return 0
    allowed, _, retry = await rate_service.check(
        state.settings, state.rate_engine, state.limiter, key, limit
    )
    return 0 if allowed else retry


def _again(
    settings: Settings,
    site: Publication,
    form: site_forms.Form,
    values: dict[str, str],
    message: str,
    issued: str | None = None,
) -> Response:
    """The form once more with what was typed, so that nothing is lost."""
    stamp = issued or site_forms.stamp(settings, site.id, form.id)
    body = f'<p role="alert">{escape(message)}</p>' + site_forms.write_form(form, "", stamp, values)
    return _page("Not sent", body, 422)


def _too_many(retry: int) -> Response:
    return _page("Too many tries", "<p>Try again later</p>", 429, {"Retry-After": str(retry)})


async def _find(session: SessionDep, name: str) -> Publication | None:
    if not NAME.match(name):
        return None
    try:
        return await published_service.find(session, name)
    except AppError:
        return None


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.app_env)
    engine = create_engine(settings.database_url)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        get_logger().info("startup", env=settings.app_env, service="publishing")
        yield
        await engine.dispose()
        await app.state.rate_engine.dispose()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = settings
    app.state.engine = engine
    app.state.rate_engine = create_rate_engine(settings.database_url)
    app.state.session_factory = create_session_factory(engine)
    app.state.limiter = SlidingWindowLimiter()
    app.state.storage = create_storage(settings)

    @app.middleware("http")
    async def guard(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        host = request.headers.get("host", "").lower()
        if request.url.path != "/_health" and host != settings.publish_host:
            response = _not_found()
        else:
            try:
                response = await call_next(request)
            except Exception as exc:
                get_logger().error("publishing_failed", error_type=type(exc).__name__, exc_info=exc)
                response = _page("Something went wrong", "", 500)
        for key, value in HEADERS.items():
            response.headers[key] = value
        return response

    app.add_middleware(
        BodyLimit,
        limit_for=lambda method, path: MESSAGE_BYTES if path.endswith("/_send") else FORM_BYTES,
    )

    @app.exception_handler(SlowBody)
    async def slow(_request: Request, _exc: Exception) -> Response:
        text = "<p>It took too long to arrive. Go back and send it again</p>"
        return _page("Not sent", text, 408, {"Connection": "close"})

    @app.get("/_health")
    async def health() -> Response:
        return PlainTextResponse("ok")

    @app.get("/robots.txt")
    async def robots() -> Response:
        # Crawling is allowed so that each page's own noindex is seen.
        return PlainTextResponse("User-agent: *\nDisallow:\n")

    @app.get("/_report")
    async def report_form(site: str = "") -> Response:
        return _report_page(site[:200])

    @app.post("/_report")
    async def report(request: Request, session: SessionDep) -> Response:
        who = published_service.address_key(settings, client_ip(request))
        if retry := await _limited(request, f"pubreport:{who}", 3):
            return _too_many(retry)
        fields = await _form(request, session)
        site = await _find(session, _site_name(fields.get("site", "")))
        if site is None:
            return _report_page(fields.get("site", "")[:200], "No page at that address", 404)
        try:
            await published_service.report(session, site, fields.get("reason", ""))
        except AppError as exc:
            return _report_page(site.name, exc.message, 422)
        return _report_page("", "Report sent")

    @app.post("/{name}/_unlock")
    async def unlock(name: str, request: Request, session: SessionDep) -> Response:
        site = await _find(session, name)
        if site is None:
            return _not_found()
        who = published_service.address_key(settings, client_ip(request))
        retry = await _limited(request, f"publock:{site.id}:{who}", 5) or await _limited(
            request, f"publock:{site.id}", 30
        )
        if retry:
            return _too_many(retry)
        fields = await _form(request, session)
        value = published_service.grant(settings, site, fields.get("password", "")[:128])
        if value is None:
            return _password_page(name, wrong=True)
        response = RedirectResponse(f"/{name}/", 303)
        response.set_cookie(
            COOKIE,
            value,
            max_age=published_service.ACCESS_SECONDS,
            path=f"/{name}/",
            httponly=True,
            samesite="lax",
            secure=(settings.publish_url or "").startswith("https"),
        )
        return response

    @app.post("/{name}/_send")
    async def send(name: str, request: Request, session: SessionDep) -> Response:
        site = await _find(session, name)
        if site is None:
            return _not_found()
        if not published_service.has_access(settings, site, request.cookies.get(COOKIE)):
            return _password_page(name)
        who = published_service.address_key(settings, client_ip(request))
        retry = await _limited(
            request, f"pubform:{site.id}:{who}", SENDS_A_MINUTE
        ) or await _limited(request, f"pubform:{site.id}", SITE_SENDS_A_MINUTE)
        if retry:
            return _too_many(retry)
        fields = await _form(request, session)
        # Meanwhile the site may have been changed, locked or taken off.
        site = await _find(session, name)
        if site is None:
            return _not_found()
        if not published_service.has_access(settings, site, request.cookies.get(COOKIE)):
            return _password_page(name)
        found = await published_service.form(session, site, fields.get("_form", ""))
        if found is None:
            return _page("Not sent", "<p>This form is not here any more</p>", 404)
        form, page = found
        sent = RedirectResponse(f"/{name}/_sent?form={form.id}", 303)
        # A field no person sees: whoever filled it is answered like anyone else.
        if fields.get(site_forms.HONEYPOT):
            return sent
        values, wrong = site_forms.clean_values(form, fields)
        issued = fields.get("_time", "")
        age = site_forms.stamp_age(settings, site.id, form.id, issued)
        if age is None or age > site_forms.STAMP_SECONDS:
            return _again(settings, site, form, values, "Please send it again")
        if age < settings.publish_form_min_seconds:
            return _again(settings, site, form, values, "Sent too quickly. Send again", issued)
        if wrong:
            return _again(settings, site, form, values, wrong, issued)
        if not await visitor_service.receive(session, site, page, site_forms.answers(form, values)):
            return _page("Not sent", "<p>This form is not taking messages</p>", 503)
        return sent

    @app.get("/{name}/_sent")
    async def thanks(name: str, request: Request, session: SessionDep, form: str = "") -> Response:
        site = await _find(session, name)
        if site is None:
            return _not_found()
        if not published_service.has_access(settings, site, request.cookies.get(COOKIE)):
            return _password_page(name)
        found = await published_service.form(session, site, form)
        if found is None:
            return _not_found()
        return _page("Sent", f"<p>{escape(found[0].thanks)}</p><p><a href='./'>Back</a></p>", 200)

    @app.api_route("/{name}", methods=["GET", "HEAD"])
    async def bare(name: str, session: SessionDep) -> Response:
        if await _find(session, name) is None:
            return _not_found(clear=bool(NAME.match(name)))
        return RedirectResponse(f"/{name}/", 308, headers={"Cache-Control": "no-store"})

    @app.api_route("/{name}/{path:path}", methods=["GET", "HEAD"])
    async def serve(
        name: str, path: str, request: Request, session: SessionDep, storage: StorageDep
    ) -> Response:
        site = await _find(session, name)
        if site is None:
            return _not_found(clear=bool(NAME.match(name)))
        if not published_service.has_access(settings, site, request.cookies.get(COOKIE)):
            return _password_page(name)
        try:
            page = await published_service.read(
                session, storage, site, path, settings.publish_origin or ""
            )
        except AppError:
            return _not_found()
        is_page = page.mime.startswith("text/html")
        if (
            is_page
            and site.count_visits
            and request.method == "GET"
            and not visitor_service.is_robot(
                request.headers.get("user-agent", ""),
                request.headers.get("sec-purpose", "") + request.headers.get("purpose", ""),
            )
        ):
            await visitor_service.count(session, site, page.path)
        # Only the server writes `<form`: everything a user wrote has `<` escaped.
        has_form = is_page and b"<form " in page.data
        headers = {
            "Content-Security-Policy": SITE_CSP,
            # Every use is checked with the server again, so unpublishing works at once.
            "Cache-Control": "private, no-store" if site.password_hash else "public, no-cache",
            "ETag": page.etag,
        }
        if not site.indexable or site.password_hash:
            headers["X-Robots-Tag"] = "noindex, nofollow"
        if has_form:
            # Each send carries the time the page was given out, so it is never reused.
            del headers["ETag"]
            headers["Content-Security-Policy"] = SITE_FORM_CSP
            headers["Cache-Control"] = "private, no-store"
            data = site_forms.stamp_page(settings, site.id, page.data)
            return Response(data, media_type=page.mime, headers=headers)
        if not site.password_hash and request.headers.get("if-none-match") == page.etag:
            return Response(status_code=304, headers=headers)
        if page.stored:
            key, size = page.stored
            headers["Accept-Ranges"] = "bytes"
            try:
                part = wanted_range(request.headers.get("range"), size)
            except AppError as exc:
                return Response(
                    status_code=exc.status_code, headers={**headers, **(exc.headers or {})}
                )
            start, end = part or (0, size - 1)
            headers["Content-Length"] = str(end - start + 1)
            if part:
                headers["Content-Range"] = f"bytes {start}-{end}/{size}"
            status = 206 if part else 200
            if request.method == "HEAD":
                return Response(status_code=status, media_type=page.mime, headers=headers)
            return StreamingResponse(
                storage.stream(key, start, end), status, headers=headers, media_type=page.mime
            )
        return Response(page.data, media_type=page.mime, headers=headers)

    return app


def app_from_env() -> FastAPI:
    return create_app()
