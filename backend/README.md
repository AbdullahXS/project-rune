# Rune backend (M1.5)

FastAPI + SQLAlchemy 2 (async) + PostgreSQL. Layers: `api/routes` (thin) -> `services` (logic) ->
`repositories` (SQL only). Auth lives in the isolated `current_user` dependency (`app/api/deps.py`).

## Setup
```bash
cd backend
uv sync
cp .env.example .env        # set JWT_SECRET (>= 32 chars) and DATABASE_URL
uv run alembic upgrade head
uv run uvicorn app.main:app_from_env --factory --reload   # http://localhost:8000/docs
```
Needs a PostgreSQL 14+ reachable at `DATABASE_URL` (`postgresql+asyncpg://...`).

## One-command dev server
```bash
uv run python -m app.dev        # or, from the repo root: pnpm api:dev
```
Serves http://127.0.0.1:8000 (docs at `/docs`) with reload, after running `alembic upgrade head`.
Uses `DATABASE_URL` if set; otherwise starts an embedded Postgres (pgserver) with its data in
`backend/.devdb/pgdata` (persistent, git-ignored). If `JWT_SECRET` is unset, one is generated into
`backend/.devdb/jwt_secret` (git-ignored, never printed). Refuses to run with `APP_ENV=prod`.

## OpenAPI contract
`openapi.json` is checked in and drift-tested. After changing routes or schemas, regenerate it:
```bash
uv run python -m app.openapi_export
```
Operation IDs are `<tag>_<action>` (e.g. `auth_login`, `projects_put_document`). Errors use the
`{"error": {code, message, details}}` envelope; the 409 of `PUT /projects/{id}/document` is typed
(`RevisionConflictEnvelope`, `error.details.current_revision`).

## Test / lint
```bash
uv run ruff check . && uv run ruff format --check .
uv run pytest -q
```
Integration tests run against real PostgreSQL: set `TEST_DATABASE_URL` to use your own server
(the DB is migrated with Alembic and TRUNCATEd per test - use a scratch database), otherwise a
throwaway embedded server is started via the `pgserver` dev dependency. If neither works they are
skipped with a reason.

Run notes: locally the `pgserver` dev dependency provides the embedded Postgres; CI sets
`TEST_DATABASE_URL` to a Postgres 17 service container.

## Deployment notes
- The reverse proxy must enforce a request-body limit of 8 MB or less.
- `X-Forwarded-For` is deliberately not trusted (rate limiting keys on the socket peer IP) until a
  trusted-proxy setting exists.

## Contract
`app/contracts/document.schema.json` and `app/contracts/minimal-document.example.json` are copies
of the files in `packages/document/schemas/`. Tests fail if they differ; after regenerating, copy
them over. New projects without a document are built from the template (fresh id, name, kind, times).
`PUT /document` is authoritative: `projects.name`/`kind` are synced from `document.meta`.

## Auth model
- Web: httpOnly cookies `rune_access` (path `/`) and `rune_refresh` (path `/auth`), SameSite=Lax,
  Secure unless `APP_ENV=dev`. Cookie-authenticated state-changing requests (and cookie
  refresh/logout) must send `X-Rune-CSRF: 1`. This works because cross-site forms/images cannot set
  custom headers, and a cross-origin `fetch` that sets one triggers a CORS preflight which only the
  allow-listed `CORS_ORIGINS` pass.
- Desktop/non-browser: `"client": "desktop"` on login/refresh/logout returns/accepts tokens in the
  JSON body; send `Authorization: Bearer <access>` (no CSRF header needed).
- Refresh tokens rotate on every use; replaying a rotated token revokes the whole family.
- Rate limiting is in-memory and single-instance (multi-instance path: Postgres-backed store).
