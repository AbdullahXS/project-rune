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

The apps people download do not speak of servers. For yours, build them with `VITE_RUNE_SERVER=1` in the environment; then **Sign in** asks for the server, and you enter `https://<your domain>`, without `/studio`. An app that already used your server keeps its way to it. The files here build the web app this way by themselves; if you build Studio in another way, set the same variable.

If something else on the server holds port 80 or 443, set `HTTP_PORT` and `HTTPS_PORT` in `infrastructure/.env`. Certificates are only given out through the usual two, so whatever holds them must pass them on.

`infrastructure/scripts/check-deployed.sh <app> <sites>` looks at a server as a browser would: the pages, Studio, the API, and a website that it publishes and reads. It leaves an account and a project behind, so use it on a server made for testing.

## Optional services

Leave these empty and the app says "not configured" where they would be used.

| Service | Settings | Without it |
|---|---|---|
| Email | `SMTP_*` | Invitation links are shown for copying. Password recovery by email is unavailable |
| Notices to browsers while Rune is closed | `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Notices are in the app and in emails only |
| S3 or R2 storage | `STORAGE_BACKEND=s3`, `S3_*`, `STORAGE_ORIGIN` | Files are kept in the `files` volume |

For notices, make a key once with `docker compose run --rm --no-deps api python -m app.core.push_crypto` and put the line it prints into `VAPID_PRIVATE_KEY`. `VAPID_SUBJECT` is whom a push service may write to about them, such as `mailto:ops@example.com`; without it, `CONTACT` or `PUBLIC_APP_URL` is used. The server then calls the push services of people's browsers (Google, Mozilla, Apple, Microsoft), which see that there is a notice but not what it says. With another key everybody's browser asks again by itself the next time they open Rune.

`STORAGE_ORIGIN` must be the host in signed links; the page's security policy blocks other hosts.

`AI_ORIGINS` lists the AI services people may use in a browser with a key of their own, by default Anthropic and OpenAI. Requests go from their browser straight to the service; this server sees neither key nor text. Set it to an empty value to allow none.

## Accounts and your own texts

All optional, in `infrastructure/.env`; then `docker compose up -d`.

- **Who may make an account.** Everybody, until you set `SIGN_UPS=invited` (only invited people) or `SIGN_UPS=domains` with `SIGN_UP_DOMAINS=example.com` (invited people, and addresses of these domains once they are confirmed by email, so email has to be set up). Create the first account before you close it.
- **Privacy, terms, contact.** `PRIVACY_URL`, `TERMS_URL` and `CONTACT` are shown when an account is made, in About and on client pages. Drafts to begin with are in [docs/legal](../legal/README.md); they are not approved texts.
- **Security log.** Owners read their organisation's log for `SECURITY_LOG_DAYS` days (365).
- **Room for personal accounts.** `PERSONAL_STORAGE_BYTES` is the most one account may keep outside organisations: files, projects and their versions. Not set, there is no limit, and with open sign-ups one stranger can then fill the disk. Over the limit nothing is lost and saving goes on; new files, projects and versions kept by hand are refused.
- **Guessing passwords.** Many wrong tries at one account make the next one wait, from half a minute up to five, also when they come from many addresses. Where somebody has signed in before, tries from elsewhere do not hold them up. With email set up, the owner of a confirmed address is told, once a week at most. There is nothing to set.
- **Large files.** The library and deliveries take files up to `MAX_LARGE_UPLOAD_BYTES` (2 GiB), sent in pieces.
- **Picture and material sources.** This server asks NASA, the Cleveland Museum of Art, ambientCG and Poly Haven on behalf of signed-in people. `RELAY_SOURCES` names the ones to allow; empty allows none.

## Publishing websites

Off until you give it an address; Studio then says "Not set up".

1. Register a domain of its own for published pages, not Studio's and not a subdomain of it, and point it at this server.
2. In `infrastructure/.env`: `PUBLISH_URL=https://sites.example.net` and `PUBLISH_ADDRESS=sites.example.net`.
3. `docker compose up -d`. The `publish` service serves the sites; Caddy gets the certificate.
4. Put `https://sites.example.net/_report` where visitors can find it (your terms or contact page), and look at the reports: `docker compose exec api python -m app.publish_admin reports`. `takedown <name>` closes a page for good, `restore <name>` allows it again.

On a development machine: start `uv run uvicorn app.publishing:app_from_env --factory --port 8040` beside the API, with `PUBLISH_URL=http://sites.localhost:8040` and `PUBLISH_CHECK_URL=http://127.0.0.1:8040` for both.

## Update

```bash
docker compose run --rm --entrypoint sh backup /scripts/backup.sh
git pull && docker compose up --build --detach
```
Migrations run before the new API starts.

`git pull` and `up --build` belong together: the settings of the services and the image change in step. Always start all services, not one of them, so that `migrate` runs first.

`migrate` also makes two roles in the database, one for the API and one for the server of published websites, and writes how they sign in into two volumes (`api-access`, `publish-access`). There is nothing to fill in, and your password in `.env` stays as it is. After the first update that does this, visitors of a published website with a password enter it once more, and `app.publish_admin` runs in the service `api`, no longer in `publish`.

If the API cannot sign in to its database, repeat that step: `docker compose run --rm migrate`, then `docker compose restart api worker publish`.

**Make the backup first when updating to 0.5.0** (the first command above does it), and keep it: from this version on, deleted work is really erased. See the next section.

## Deleted work

A deleted project, library item or organisation can be brought back for 30 days ("Recently deleted"). Each one shows the day it goes. After that a daily job erases it for good; the files go too, unless a delivery, a published version, another project or the library still uses them. An organisation goes with all its files. Erased things stay in your backups until those are rotated.

- `DELETED_KEEP_DAYS=30` sets the days for what is deleted from now on.
- `DELETED_KEEP_DAYS=0` switches the erasing off: nothing goes by itself, and what is deleted meanwhile never gets a day. If you switch it on again, things whose day has passed go with the next run.
- What was deleted before the update to 0.5.0 gets 30 days from the day of the update, whatever the setting says. With 0 it stays.

## Backups

- A database dump and an archive of uploaded files are written daily to `infrastructure/backups` and kept for 14 days (`BACKUP_DIR`, `BACKUP_KEEP_DAYS`). **Copy them to another machine**; a backup on the same server doesn't survive losing the server.
- With S3 storage, files are not in the archive. Turn on versioning in the bucket.
- Keep `infrastructure/.env` somewhere safe. Without `ENCRYPTION_KEY`, two-step sign-in secrets can't be read.

Restore into an empty database (the script refuses any other):
```bash
docker compose stop api worker publish
docker compose exec db createdb -U rune restored
docker compose run --rm -e PGDATABASE=restored --entrypoint sh backup /scripts/restore.sh /backups/rune-<time>.dump
```
Check it, then rename `rune` out of the way and `restored` to `rune` with `ALTER DATABASE … RENAME TO …`, and unpack the files archive into the `files` volume. Then `docker compose run --rm migrate`, which brings an older backup up to date and gives the roles their rights, and `docker compose up -d`.

## Encryption

- In transit: the web server gets and renews its certificate by itself. Rune refuses to send secrets to a server without HTTPS.
- In the database: two-step sign-in secrets, integration credentials and webhook secrets are encrypted with `ENCRYPTION_KEY`; passwords, sessions and links are stored as hashes only.
- On disk: **turn on encryption where the volumes live** (the provider's encrypted disks, or LUKS on your own server), and keep backups on encrypted storage. In S3, bucket encryption is on by default; leave it on.

## Monitoring

- Point an uptime monitor at `/api/health/ready` (503 when the database is unreachable).
- `/api/metrics` answers Prometheus once `METRICS_TOKEN` is set:
  ```yaml
  # prometheus.yml
  rule_files: [alerts.yml]
  scrape_configs:
    - job_name: rune   # the rules and the dashboard ask for this name
      scheme: https
      metrics_path: /api/metrics
      authorization: { credentials: "<METRICS_TOKEN>" }
      static_configs: [{ targets: ["studio.example.com"] }]
  ```
  `infrastructure/monitoring/alerts.yml` has the rules: it does not answer, more than 2 % of requests fail, a route is slow, background work stands still, a job was given up. `infrastructure/monitoring/dashboard.json` is for Grafana (Dashboards, New, Import). Counters are kept in each process; with several API processes, ask each of them and not the address in front.
- `ERROR_REPORT_DSN` (`https://key@host/project`) sends errors of the program to Sentry, GlitchTip or another service that takes the same format, at a public `https` address. It gets the kind of error, the pattern of the route and the place in the program; never messages, values, addresses or people. Empty: nothing is sent.
- Logs are JSON lines with a request id: `docker compose logs -f api worker`. Watch for `unhandled_exception` and `worker_error`, and for `BACKUP FAILED` in the `backup` service.

## Limits

- Rate limits are counted in Postgres in production, so they hold across several API processes.
- With a managed Postgres, the role that owns the tables must be able to `SET ROLE rune_app`; the migration stops with an error otherwise. To give the API and the publishing server roles of their own there, run `python -m app.db_roles` after each migration with `DATABASE_URL` of the owner and `ACCESS_DIR` set to a folder, and start each server with `SECRETS_DIR` set to its folder in there (`api` or `publish`). Where the owner may not make roles, it says what an administrator has to run once. `pg_dump` needs a role that may bypass row-level security.
- The API believes the bundled proxy about the caller's address because only that proxy can reach it. Never publish port 8000.
- Rate limits are per caller address. If another proxy or load balancer is in front of the bundled one, set `TRUSTED_PROXIES` in `infrastructure/.env` to that proxy's addresses, or everyone will appear to be one caller. The default (`127.0.0.1/32`) trusts no forwarded address; never set a range that your users can connect from.
- Request bodies are limited to 8 MB, and 64 MB on the file upload routes only.
