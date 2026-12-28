# Deployment

One server with Docker runs everything: Postgres, API, worker, the public page and the web app with automatic HTTPS, and a daily backup. The editor itself also works with no server at all.

## Install

1. Point a domain at the server and open ports 80 and 443.
2. Copy the settings file and fill in the domain, a database password (letters and digits only, since it goes into a URL) and two different secrets:
   ```bash
   cp infrastructure/.env.example infrastructure/.env
   python3 -c "import secrets; print(secrets.token_urlsafe(48))"
   ```
3. Start it:
   ```bash
   cd infrastructure
   docker compose up --build --detach
   docker compose ps          # api and db should be "healthy"
   ```
4. `https://<your domain>/studio` is the app, and `https://<your domain>` leads there. Open the app and create the first account. `https://<your domain>/api/health/ready` answers `{"status":"ok","db":"up"}`.

In the Windows app, enter `https://<your domain>` as the server, without `/studio`.

## Optional services

Leave these empty and the app says "not configured" where they would be used.

| Service | Settings | Without it |
|---|---|---|
| Email | `SMTP_*` | Invitation links are shown for copying. Password recovery by email is unavailable |
| S3 or R2 storage | `STORAGE_BACKEND=s3`, `S3_*`, `STORAGE_ORIGIN` | Files are kept in the `files` volume |

`STORAGE_ORIGIN` must be the host in signed links; the page's security policy blocks other hosts.

`AI_ORIGINS` lists the AI services people may use in a browser with a key of their own, by default Anthropic and OpenAI. Requests go from their browser straight to the service; this server sees neither key nor text. Set it to an empty value to allow none.

## Publishing websites

Off until you give it an address; Studio then says "Not set up".

1. Register a domain of its own for published pages, not Studio's and not a subdomain of it, and point it at this server.
2. In `infrastructure/.env`: `PUBLISH_URL=https://sites.example.net` and `PUBLISH_ADDRESS=sites.example.net`.
3. `docker compose up -d`. The `publish` service serves the sites; Caddy gets the certificate.
4. Put `https://sites.example.net/_report` where visitors can find it (your terms or contact page), and look at the reports: `docker compose exec publish python -m app.publish_admin reports`. `takedown <name>` closes a page for good, `restore <name>` allows it again.

On a development machine: start `uv run uvicorn app.publishing:app_from_env --factory --port 8040` beside the API, with `PUBLISH_URL=http://sites.localhost:8040` and `PUBLISH_CHECK_URL=http://127.0.0.1:8040` for both.

## Update

```bash
docker compose run --rm --entrypoint sh backup /scripts/backup.sh
git pull && docker compose up --build --detach
```
Migrations run before the new API starts.

## Backups

- A database dump and an archive of uploaded files are written daily to `infrastructure/backups` and kept for 14 days (`BACKUP_DIR`, `BACKUP_KEEP_DAYS`). **Copy them to another machine**; a backup on the same server doesn't survive losing the server.
- With S3 storage, files are not in the archive. Turn on versioning in the bucket.
- Keep `infrastructure/.env` somewhere safe. Without `ENCRYPTION_KEY`, two-step sign-in secrets can't be read.

Restore into an empty database (the script refuses any other):
```bash
docker compose stop api worker
docker compose exec db createdb -U rune restored
docker compose run --rm -e PGDATABASE=restored --entrypoint sh backup /scripts/restore.sh /backups/rune-<time>.dump
```
Check it, then rename `rune` out of the way and `restored` to `rune` with `ALTER DATABASE … RENAME TO …`, unpack the files archive into the `files` volume, and start `api` and `worker`.

## Encryption

- In transit: the web server gets and renews its certificate by itself. Rune refuses to send secrets to a server without HTTPS.
- In the database: two-step sign-in secrets, integration credentials and webhook secrets are encrypted with `ENCRYPTION_KEY`; passwords, sessions and links are stored as hashes only.
- On disk: **turn on encryption where the volumes live** (the provider's encrypted disks, or LUKS on your own server), and keep backups on encrypted storage. In S3, bucket encryption is on by default; leave it on.

## Monitoring

- Point an uptime monitor at `/api/health/ready` (503 when the database is unreachable).
- `/api/metrics` answers Prometheus once `METRICS_TOKEN` is set.
- Logs are JSON lines with a request id: `docker compose logs -f api worker`. Watch for `unhandled_exception` and `worker_error`, and for `BACKUP FAILED` in the `backup` service.

## Limits

- Rate limits are counted in Postgres in production, so they hold across several API processes.
- With a managed Postgres, the login role must be able to `SET ROLE rune_app`; the migration stops with an error otherwise. `pg_dump` needs a role that may bypass row-level security.
- The API believes the bundled proxy about the caller's address because only that proxy can reach it. Never publish port 8000.
- Rate limits are per caller address. If another proxy or load balancer is in front of the bundled one, set `TRUSTED_PROXIES` in `infrastructure/.env` to that proxy's addresses, or everyone will appear to be one caller. The default (`127.0.0.1/32`) trusts no forwarded address; never set a range that your users can connect from.
- Request bodies are limited to 8 MB, and 64 MB on the file upload routes only.
