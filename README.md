# Project Rune

Rune turns an idea into a complete, editable, visually consistent digital experience: a website, an interface, and the graphics and motion that go with it, all driven by one brand identity and owned by the user as a portable file. The core loop is describe, generate a structured project, edit it directly, refine with AI, check quality, and export clean code and assets. Every step works on one typed document, and AI changes that document through validated operations rather than producing flattened images or opaque code.

## Status

Project Rune is in **Phase 1 (foundation)**. It is **not usable yet**: there is no released build, no hosted service, and no stable API. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for what is done, in progress, and pending.

## Repository layout

```
apps/
  studio/      Editor (React + Vite, runs in the browser)
  desktop/     Tauri 2 desktop shell (Phase 8, not yet created)
  marketing/   Marketing site (Phase 9, not yet created)
packages/
  document/    @rune/document: schema, operations, history, validation
  compiler/    @rune/compiler: document to CSS/HTML/React/SVG
backend/       FastAPI app and worker (Python, managed with uv)
docs/
  planning/    Product and technical plan
  architecture/ Architecture decision records (ADRs)
  guides/      Setup and contributor guides
```

## Quick start

Full setup, environment variables, and database steps are in [docs/guides/development.md](docs/guides/development.md).

```bash
corepack enable          # or: npm i -g pnpm@12.30.1
pnpm install
pnpm check               # Biome + typecheck
pnpm test
```

## Documentation

- [Product and technical plan](docs/planning/2026-12-22-product-and-technical-plan.md)
- [Architecture decision records](docs/architecture/README.md)
- [Development guide](docs/guides/development.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

## License

License not yet chosen — all rights reserved until then (see "Decisions that need the owner" in the [product and technical plan](docs/planning/2026-12-22-product-and-technical-plan.md)).
