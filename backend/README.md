# Rune backend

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

## Background worker
Email and other slow work goes through the `jobs_queue` table (SKIP LOCKED, retries with backoff,
at-least-once, handlers must be idempotent). Production runs `uv run python -m app.worker`
(`--once` drains what is due and exits). `app.dev` sets `RUN_WORKER=true`, which runs the same loop
inside the API process.

## Production operations
All under `/orgs/{org_id}`. Jobs, tasks, discussion, deliveries and presets are internal
(guests get 403); guests with comment access can raise requests and take part in reviews.

- Requests -> jobs: `POST requests/{id}/accept` creates the job in one transaction and is
  idempotent. The brief follows the request to its job.
- Jobs move through one state machine (`services/job_states.py`); illegal moves and stale
  `version` values answer 409. Reviews and deliveries move jobs automatically.
- Reviews pin an immutable snapshot and its files. The outcome is computed only in
  `review_service._evaluate`, under a row lock.
- Deliveries say "approved" only when the claimed review is approved and the project still has
  exactly that content. Sending anything else needs a manager and a recorded reason. Sent
  deliveries cannot change. The worker builds the ZIP. The server cannot verify that an
  uploaded file was rendered from the approved document; the status is about the project.
- Scheduled procedures and due-soon reminders run from the worker, so without `app.worker`
  (or `RUN_WORKER=true`) nothing scheduled happens. After downtime only the latest missed
  occurrence is created.

### Share links (`/share/{token}`)
Public. Tokens are random 256-bit values stored only as hashes and shown once. A passcode, when
set, goes in the `X-Share-Passcode` header (five failures lock the link for 15 minutes).
Unknown, expired and revoked links answer the same 404. Names and emails typed by visitors are
self-declared and reported as `verified: false`. Responses are `no-store` / `no-referrer`, and
tokens are redacted from this app's logs. Configure any reverse proxy to do the same.

## Storage
`GET /orgs/{org_id}/storage-usage` gives the stored bytes and file count (staff only).

The worker removes files nothing refers to once a day: no project, resource, request, review or
delivery row points at them and no document or snapshot names their hash. A file is kept for
`BLOB_GC_GRACE_HOURS` (default 72, minimum 24) after it was last stored or reused; a deleted
resource stops counting after the same period. See what would go with
`uv run python -m app.worker --gc --dry-run`, run it now with `--gc`, or turn the daily run off
with `BLOB_GC_ENABLED=false`. Objects left behind by a failed upload (no database row) are not
found by this.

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
- The reverse proxy must enforce a request-body limit of 8 MB or less, raised to
  `MAX_UPLOAD_BYTES` plus 64 KB for `POST /projects/{id}/assets` and `/orgs/{id}/resources`.
- The database login role runs the migrations and must be able to `SET ROLE rune_app`. With
  `CREATEROLE` the migration creates and grants it; otherwise a DBA first runs
  `CREATE ROLE rune_app NOLOGIN; GRANT rune_app TO <login role>;`.
- `python -m app.db_roles`, run after the migrations, makes `rune_api` and `rune_publish` and writes
  their addresses below `ACCESS_DIR`; the servers read them through `SECRETS_DIR`. What
  the publishing server reads or writes must be listed there in `PUBLISH_RIGHTS`; the tests run as
  these roles, so a missing right fails.
- Run at least one `app.worker`. Set `ENCRYPTION_KEY` so that rotating `JWT_SECRET` does not
  invalidate two-factor secrets.
- `X-Forwarded-For` is deliberately not trusted (rate limiting keys on the socket peer IP) until a
  trusted-proxy setting exists.

## Platform: API, webhooks, extensions, integrations

Developer documentation is in [`docs/developers/`](../docs/developers/getting-started.md).

- API keys and `/v1` (`openapi-v1.json`; `openapi-v1.baseline.json` is frozen and a test fails
  on breaking changes). `python -m app.openapi_export` also regenerates the API reference.
- Webhooks, chat notifications, S3 export and OIDC leave through `app/core/outbound.py` only
  (HTTPS, public addresses, pinned, no redirects). They are sent by the worker.
- Extensions come from `app/extensions/catalogue.json`; rebuild the examples with
  `pnpm --filter @rune/extension-sdk examples`, and after changing the manifest model run
  `python -m app.extensions.export_schema`.
- OIDC needs `PUBLIC_API_URL`; register `<PUBLIC_API_URL>/auth/oidc/callback` with the provider.
  Only an owner can configure it. Email domains are not proven by DNS: instead an account is
  never linked by email, SSO cannot open an account that belongs to another organisation or uses
  two-step sign-in, and a password reset unlinks it.

## Plans, billing and operations

- Plans are in `app/billing/plans.py`. `DEFAULT_PLAN` (self-hosted: `unlimited`) applies without a
  subscription. Over a limit only adding is refused (`402 plan_limit`).
- Billing is off until `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and a price are set. Point
  Stripe at `POST /billing/webhook` with `checkout.session.completed`,
  `customer.subscription.created|updated|deleted` and `invoice.payment_failed`.
- `GET /metrics` (Prometheus) answers only with `METRICS_TOKEN`. Counters are per process.
- `infrastructure/monitoring` asks for these numbers; a test holds the two together. Errors go to
  `ERROR_REPORT_DSN` when it is set, without anything about people (`core/error_reports.py`).
- Notices with Rune closed need `VAPID_PRIVATE_KEY`; the worker sends them.
- Rate limits are shared through Postgres in prod (`RATE_LIMIT_BACKEND`); if that fails each
  process counts for itself.
- Security events are log lines with `"event": "security"` and a `type`; they carry ids only.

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
- Refresh tokens rotate on every use; replaying a rotated token revokes the whole family. Within ten
  seconds, while its successor is unused, it gets that same successor again.
- Rate limiting is in-memory and single-instance (multi-instance path: Postgres-backed store).

## Organisations and authorisation
`app/services/access.py` is the only place access is decided. Unknown or invisible ids answer 404;
a visible object with too little role answers 403. Roles: owner > admin > manager > creator >
viewer, plus guest. Workspace levels: view < comment < edit.

| Role | Workspaces | Manage |
|---|---|---|
| owner / admin | all, edit | members, settings (owner deletes the organisation) |
| manager | all, edit | invitations, teams, clients, workspaces, grants |
| creator | edit; restricted ones need a grant | library content |
| viewer | view (comment by grant); restricted ones need a grant | nothing |
| guest | only granted, at the granted level | nothing |

Row-Level Security is the second barrier: organisation requests run `SET LOCAL ROLE rune_app` and
set `app.org_id`. **A new table with `org_id` needs a policy and grants in its own migration**
(a test fails otherwise). Personal projects (`org_id` null) stay owner-only.

## Files
Uploads are sniffed by magic bytes (PNG, JPEG, WebP, AVIF, GIF, SVG, WOFF2, WOFF, TTF, OTF, PDF);
rasters are re-encoded without metadata, unsafe SVG is rejected, SVG and PDF are only ever served
as attachments. Blobs are content-addressed per tenant. Storage is local disk
(`var/storage`) unless `STORAGE_BACKEND=s3`. Deleting a resource is soft; unreferenced blobs are
not garbage-collected yet.

## Email
SMTP when `SMTP_HOST` is set. Otherwise dev and test write `.eml` files to `var/outbox`, and
production reports email as not configured (`GET /capabilities`). Invitation tokens are returned
to the inviter whenever no real email will be sent.

## Sign-in with two-factor
`POST /auth/login` answers `401 mfa_required` with `error.details.mfa_token`; finish with
`POST /auth/mfa/verify {mfa_token, code, client}` (TOTP or a recovery code).
