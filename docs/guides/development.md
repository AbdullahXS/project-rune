# Development guide

This guide covers setting up a local development environment for Project Rune.

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 24 LTS | Required by `engines` in the root `package.json`. |
| pnpm | 12.30.1 | Pinned by the `packageManager` field. Install with `corepack enable` (preferred) or `npm i -g pnpm@12.30.1`. |
| Python | 3.12 | On Windows, `py -3.12` selects the interpreter. |
| uv | latest | Python project and dependency manager for `backend/`. |
| PostgreSQL | 17 | Native install (EDB installer or `winget`) **or** a Neon dev branch. |
| Git | current | Required. |
| Rust + MSVC Build Tools | stable | Only for the Windows app. |
| Docker | — | Optional. Not required for development. |

## Install

```bash
corepack enable            # or: npm i -g pnpm@12.30.1
pnpm install               # installs all workspace packages
cd backend && uv sync && cd ..   # Python dependencies (once backend/ exists)
```

Use `pnpm install --frozen-lockfile` when you want to be sure the lockfile is not changed.

## Environment files

Secrets live only in local `.env` files, which are git-ignored. Example files are committed.

```bash
cp backend/.env.example backend/.env                # DATABASE_URL, JWT_SECRET, STORAGE_*
cp apps/studio/.env.example apps/studio/.env        # what needs a server; never put secrets here
```

Rune has no AI features and needs no AI keys.

## Database

Create the development and test databases (PostgreSQL 17), then apply migrations:

```bash
createdb rune_dev
createdb rune_test
cd backend && uv run alembic upgrade head && cd ..
```

On Windows, `createdb` is in the PostgreSQL `bin` directory. Add it to `PATH` or run it with its full path. Use the same database names in `backend/.env` (`rune_dev`) and in `TEST_DATABASE_URL` for tests (`rune_test`).

## Running locally

Use two terminals:

```bash
# terminal 1: the editor (studio) at http://localhost:5173
pnpm dev

# terminal 2: the API at http://127.0.0.1:8000
pnpm api:dev
```

`pnpm api:dev` runs `uv run python -m app.dev` in `backend/`: it needs no `.env` and no installed PostgreSQL. It starts an embedded Postgres in `backend/.devdb/` (or uses `DATABASE_URL` if set), generates a local `JWT_SECRET` there if none is set, applies migrations and serves with reload. After changing API routes or schemas, run `cd backend && uv run python -m app.openapi_export` and commit `backend/openapi.json` (a unit test fails on drift).

### Work on what needs a server

As people get it, Studio shows nothing that needs a server: no signing in, teams, links or publishing, and no request to `/api`. `VITE_RUNE_SERVER=1` turns it on, in `apps/studio/.env` for `pnpm dev`, or in the environment of a build. A set `VITE_API_URL` does the same. The files in `infrastructure` and the end-to-end tests of these parts (`business*.spec.ts`) set it themselves.

`src/api/server.ts` answers what is offered: `offersServer()`, `hasWorkspace()` and `reachesOthers()`. A new command, panel or menu entry that needs a server gets one of them as its condition; `src/api/quiet.test.tsx` fails otherwise.

## Quality gates

Run these before opening a pull request. CI runs the same checks.

```bash
# Web workspace
pnpm check                 # Biome check + typecheck across packages
pnpm test                  # Vitest across packages and the studio

# Backend
cd backend
uv run ruff check .
uv run ruff format --check .
uv run pytest -q
```

CI also runs `pnpm exec biome ci .` (read-only, stricter), and `pnpm schemas` followed by a `git diff` check that fails when generated schemas are out of date.

End-to-end tests are Playwright:

```bash
pnpm --filter @rune/studio e2e      # the editor; RUNE_E2E_NO_BACKEND=1 leaves out what needs the backend
```

The same specs in WebKit and Firefox, and what works where: [Browsers](browsers.md).

## Regenerating schemas

The JSON Schema for the document model is generated from the Zod schema in `@rune/document`. After changing the schema, regenerate and commit the output:

```bash
pnpm schemas
git diff -- packages/document/schemas
```

Do not edit the generated files by hand.

## Builds

```bash
pnpm build                 # packages, the studio and the public page
```

### Windows app

`pnpm --filter @rune/desktop desktop:build` writes `apps/desktop/src-tauri/target/release/rune.exe` and two installers to `target/release/bundle/setup`: the usual one, and one that brings all of WebView2 for computers without internet. The installer brings everything, so the first build needs `uv` and the internet: it fetches Python, the backend's packages and WebView2.

| Command (`pnpm --filter @rune/desktop …`) | What it does |
|---|---|
| `build:service` | Puts Python, the backend and PostgreSQL into `src-tauri/service`. Needed once before `cargo build`, and after a backend change |
| `node scripts/fetch-fonts.mjs` | Fetches the fonts again after `packages/presets/src/typography.ts` gained a family |
| `check:app` | Starts the built app: blank window, errors, saving, `.rune` files, repair, fonts, the workspace on this computer. `-- --look` only opens it, `-- --exe <path>` checks an installed copy |
| `build:setup` | Only packs the installers again. Their program is in `apps/desktop/setup` |
| `check:studios`, `check:project-file`, `check:packs`, `check:models` | Try one area each in that copy of `build:check`: a film, photo and print file, a project kept in a file, a content pack, the AI models |
| `check:setup` | Installs, updates and removes Rune for real; `-- --former <installer>` begins with an earlier version. Only where Rune is not installed |
| `build:check` | Builds a copy with a name and data of its own, `.tmp/check/rune.exe`, for checks on a computer where Rune is in use (`-- --id dev.rune.check`) |
| `check:update` | Offers that copy a newer version and forged ones |
| `check:sign-in` | Signs in to a server from the built app. Needs a throwaway server on port 8000; the command is at the top of the script |

The checks refuse to run where Rune already keeps projects. Dialogs of the copy from `build:check` start in the folder of the check, and Save is only pressed when folder and name were read back from the dialog. At the end each check looks into Documents, Desktop, Downloads, Pictures, Videos and Music of the person at this computer: a new or changed file there makes it fail. It deletes nothing there.

The app accepts an update only with a signature by Rune's private update key, made for that version. The key is not in this repository. The public half and the address the app asks are in `tauri.conf.json`; the answer there is a [static file](https://v2.tauri.app/plugin/updater/#static-json-file) naming the version, the installer and its signature.

With a code-signing certificate in the Windows certificate store, set `RUNE_SIGN_CERTIFICATE` to its thumbprint. `desktop:build`, `build:setup` and `make-update.mjs` then sign the app, the installers and the small update, and ask a time server to confirm when (`RUNE_SIGN_TIMESTAMP`). Without it they are unsigned, and Windows warns at the installation.

A debug executable (`cargo build`, `desktop:dev`) shows an empty window unless the Studio dev server is running: it loads the page from there.

## Troubleshooting (Windows)

- **Shells.** Commands in this guide use POSIX syntax. Run them in Git Bash, or translate them for PowerShell (for example, `cd backend && uv run ...` becomes two commands, or `Set-Location backend; uv run ...`). Mixing shells can leave `PATH` or environment variables different from what you expect.
- **Long paths.** `node_modules` nests deeply, which can exceed the 260-character Windows path limit. Enable long paths: `git config --global core.longpaths true`, and set `LongPathsEnabled` to `1` under `HKLM\SYSTEM\CurrentControlSet\Control\FileSystem` (needs administrator rights, then a reboot). If installs still fail, move the repository closer to the drive root.
- **Line endings.** The repository uses LF (see `.editorconfig` and `.gitattributes`). If Git converts files to CRLF, check `core.autocrlf`.
- **Port in use.** If `5173` or `8000` is taken, stop the other process or change the port in the relevant config.
- **pnpm version mismatch.** If pnpm refuses to run, run `corepack enable` again, or reinstall with `npm i -g pnpm@12.30.1`. The version is read from `package.json`.
