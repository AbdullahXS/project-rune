# Changelog

All notable changes to Project Rune. Format based on Keep a Changelog; versions follow SemVer once releases begin.

## [0.3.0-alpha.1]
### Added
- **RAW photos:** open DNG and the files of common cameras, develop them and change your mind at any time.
- **Film editing:** ripple, roll, slip and slide, transitions, subtitles, colour looks and scopes, sound effects, tracking and formulas.
- **3D modelling:** edit bodies by their points, edges and faces, add modifiers, lay textures flat, let things fall, and make ray-traced pictures.
- **Interfaces:** component variants, light, dark and other modes, variables, interactions, overlays, and a code view.
- **Documents:** parent pages, text that flows from box to box, tables, a baseline grid, contents, hyphenation and pages filled from data.
- **Vector:** lines of varying width, a shape builder, brushes along a line and blends between shapes.
- **Technical drawing** at true scale, with dimensions, snapping, and DXF in and out.
- **Charts** from a table, **packaging** cut and fold lines with a 3D view, and **sprite sheets**.
- **Online AI, off by default:** use your own key for drafts and translations. Rune does everything else without it.

### Fixed on 2026-12-28
- **The installer starts on every computer.** On some it stopped with "vcruntime140.dll was not found". If you saw this, download the installer again. An installed Rune is not affected.

## [0.2.0-alpha.1]
### Added
- **A new look:** a menu bar with every command, a calmer toolbar, and roomy tools on both sides. Rune now has colours of its own: verdigris on black or white, with a mineral colour for each kind of tool.
- **Workspaces:** 16 kinds of work, from websites to packaging, each with its own tools, sizes and templates.
- **Photo editor:** layers, masks, selections, brushes, healing, clone, curves and other adjustments that stay editable. Opens and saves PSD.
- **More exports:** print PDF with bleed, marks and CMYK, plus TIFF, GIF, AVIF, ICO, PowerPoint and more.
- **Guided mode** for every kind of element, and a user guide inside the app.
- **Appearance settings:** interface size, density, higher contrast, colour-blind-safe colours, larger targets, names on icons.
- **Create:** make patterns, shapes, scenes, logo marks and textures by rule. Change them live, compare 12 variations, and open them again later with their settings.
- **Find:** built-in gradients, textures, drawings, icons, shapes, sounds, colour looks and 3D light, all offline.
- Search Wikimedia Commons, The Met, Iconify and Fontsource when you ask for it. The Windows app also searches Poly Haven for textures, 3D light and models, and tells it only that Rune is asking. Licences and credits stay with what you use, and a credits list can be copied.

## [0.1.0-alpha.4] - 2026-12-24
### Added
- **Small updates:** from this version on, Rune fetches only what changed, a few megabytes instead of the whole installer. Every other file is checked first; if one is not as delivered, nothing is changed and Rune fetches the whole installer instead.
- **About Rune** in the start page's menu: the version, what is new in each version, and details to copy when you ask for help.
- **Where used, replace** in the menu of a picture or drawing under Assets: every place it appears, drawn as it looks on its page. Choose another one, see it in each place first, and replace it in all of them or only some, in one step that can be undone. For fonts it lists the places.
- The export dialog says beforehand what the chosen format loses (motion, hover effects, links, background blur), shows the elements, and offers a format that keeps it. It also names files missing on this device, and sizes too large to draw.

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
