# Changelog

All notable changes to Project Rune. Format based on Keep a Changelog; versions follow SemVer once releases begin.

## [0.1.0-alpha.4]
### Added
- **Where used, replace** in the menu of a picture or drawing under Assets: every place it appears, drawn as it looks on its page. Choose another one, see it in each place first, and replace it in all of them or only some, in one step that can be undone. For fonts it lists the places.

## [0.1.0-alpha.3] - 2026-12-23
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
- Studio is now at `/studio`, and every earlier link still works.
- Compositions: a timeline and compositor in Studio for motion graphics. Layers, keyframes and curves, motion paths, parenting, masks and mattes, motion blur, 40 effects, nested compositions, pages as layers.
- Text animators, text on a path, shape operators and 55 editable presets; own presets are kept and shared as `.runepreset`.
- Footage and sound in compositions: import, waveforms, trim and split, volume with keyframes, playback that follows the sound.
- 3D in compositions: solid text and logos with bevels, shapes, `.glb` models, glass, metal and other physically based materials, lights with soft shadows, environments, several cameras with lens blur, letter animators in space. Handles, picking and a free view on the stage; 37 presets for arrivals, camera moves, lighting and materials.
- Particles, smoke, fire, ink and fog as layers, haze with beams of light in 3D scenes, and presets that turn words to dust, sparks, flames or drops while they stay words.
- The Windows app updates itself: **Update** on the start page, or Settings. 0.1.0-alpha.1 and alpha.2 cannot do this yet: install alpha.3 once by hand, over the old version.
- A new Windows installer: seconds instead of most of a minute, and 61 MB instead of 330 MB; a second one brings everything for computers without internet.
- Export to MP4 and WebM with sound, PNG, PNG sequence and WAV, computed on the device.

### Changed
- AI is optional and scheduled last; CI guards that nothing depends on an AI SDK.

### Fixed
- AI actors could change locked elements through `token.delete` with `reassignTo`.
- A migration returning a non-object made `loadDocument` throw instead of reporting `migration-failed`.
- Protocol-relative URLs (`//host`, `/\host`) were accepted as site-relative links.
- Font tokens pointing at missing assets passed validation.
- Hidden elements could reappear at tablet/mobile sizes when a breakpoint set `display`.
- Buttons rendered as links inherited the link underline.
