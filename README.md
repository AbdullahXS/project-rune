# Project Rune

Rune is a creative workspace for businesses: websites, app screens and graphics in one editor, together with the clients, jobs, reviews and deliveries around them. It runs in the browser and as a Windows app, works offline, keeps projects as portable `.rune` files and needs no AI service.

## Status

In development. There is no released build and no hosted service yet.

## Repository layout

```
apps/
  studio/         The app: editor and business screens (React, Vite)
  desktop/        Windows shell (Tauri 2)
packages/
  document/       Schema, operations, history, validation
  compiler/       Document to CSS, HTML, React and SVG
  patterns/       Sections, screens, graphics and templates
  presets/        Palettes, type pairings, scales
  graphics/       Vector drawing, SVG import and export
  quality/        Accessibility and design checks
  engine/         Local engine: errors, assets, scores, styles
  extension-sdk/  For extensions
backend/          API and worker (Python, FastAPI, Postgres)
docs/             Guides and developer documentation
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

- [Development guide](docs/guides/development.md)
- [Windows app](docs/guides/windows-app.md)
- [Deployment](docs/guides/deployment.md)
- [Security policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

## License

No license has been chosen. All rights reserved.
