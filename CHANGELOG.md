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

### Fixed
- AI actors could change locked elements through `token.delete` with `reassignTo`.
- A migration returning a non-object made `loadDocument` throw instead of reporting `migration-failed`.
- Protocol-relative URLs (`//host`, `/\host`) were accepted as site-relative links.
- Font tokens pointing at missing assets passed validation.
- Hidden elements could reappear at tablet/mobile sizes when a breakpoint set `display`.
- Buttons rendered as links inherited the link underline.
