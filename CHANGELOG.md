# Changelog

All notable changes to Project Rune. Format based on Keep a Changelog; versions follow SemVer once releases begin.

## [Unreleased]
### Added
- Phase 0 planning document and architecture decision records.
- `@rune/document` v1: document schema, operations, transactions, undo/redo, validation, migrations, JSON Schemas.
- `@rune/compiler` v0: Visual DNA and style compilation to CSS.
- Backend foundation: authentication, projects with revisions and snapshots.
- CI workflow and contributor documentation.
- Rune Studio editor shell: projects home, local autosave, `.rune` import/export, canvas, layer tree, inspector.
- `node.updateProps` accepts `unset` to remove optional props.
- Property-based and fuzz test suite for `@rune/document`.
- One-command local API (`pnpm api:dev`) with an embedded Postgres; OpenAPI contract with drift test.
- Studio sign-in and cloud sync with revision conflicts resolved by the user.
- Style inspector, drag-and-drop layer tree, inline text editing, structural shortcuts.
- `@rune/patterns` section library (14 responsive sections) in the Insert menu.

- Six site templates and a new-project gallery with live previews.
- Additive style props: text wrapping, lists, grid tracks, order, per-side borders, per-corner radius, transforms, transitions (reduced-motion aware), nav/aside landmarks.
- `@rune/presets`: curated palettes, type pairings, scales, brand-colour palettes, DNA diff.
- Design system drawer and brand kits (`.runekit`).
- Playwright end-to-end suite and CI job.
- Public landing page at `/` (`apps/marketing`); Studio is now at `/studio` and every earlier link still works (ADR-0018). It has a 3D scene, designs to try and films of the real Studio (ADR-0019).

### Changed
- AI is optional and scheduled last (ADR-0015); the roadmap was reordered and CI guards that nothing depends on an AI SDK.

### Fixed
- AI actors could change locked elements through `token.delete` with `reassignTo`.
- A migration returning a non-object made `loadDocument` throw instead of reporting `migration-failed`.
- Protocol-relative URLs (`//host`, `/\host`) were accepted as site-relative links.
- Font tokens pointing at missing assets passed validation.
- Hidden elements could reappear at tablet/mobile sizes when a breakpoint set `display`.
- Buttons rendered as links inherited the link underline.
