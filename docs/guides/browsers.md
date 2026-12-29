# Browsers

Rune is made with Chromium, which is also what the Windows app shows. Safari and Firefox run the same
code. What they lack is found by asking them, never by their name.

## Running the tests in another engine

```bash
pnpm --filter @rune/studio exec playwright install webkit firefox
cd apps/studio
RUNE_E2E_ENGINE=webkit pnpm exec playwright test                       # the whole list
RUNE_E2E_ENGINE=firefox pnpm exec playwright test export.spec --workers=1
```

This builds the Studio, serves it with the policy from `infrastructure/Caddyfile`, and runs the specs
named in `playwright.config.ts`. A test that needs something an engine may lack says so with
`needs(page, …)` from `e2e/fixtures.ts`: it is then left out with the reason. Tests that import source
files (`BUILT`) stay with Chromium.

`RUNE_E2E_ENGINE=chromium` runs the shorter list `HOSTED` in Chromium, and the touch specs.

## Without the internet

After one visit Studio opens, edits, saves and exports with the network off (`offline.spec.ts`).

- **Rune's own font and everything of the interface** are always there.
- **Fonts of designs, in a browser:** those that were shown or exported on this device before, in the weights used then. They come from Google Fonts and are kept from their first use on, also across updates. A font chosen for the first time without a network cannot be loaded; the design then shows a font of the system until there is one. What was loaded on the very first visit, before the worker had started, is kept from the second visit on.
- **Fonts of designs, in the Windows app:** all of them. They come with the installer.
- **Large parts**, such as the one that runs AI on this PC, are kept from their first use on.

## What each engine has

Asked on Windows 10 with Playwright 1.66.1, 2026-12-28: Chromium 161, Firefox 162, WebKit 27.2.
**Playwright's WebKit on Windows is not Safari.** Whole parts are left out of that build; the last
column says whose gap it is. What is said about Safari itself comes from its documentation and was not tried.

| | Chromium | Firefox | WebKit build | Whose gap, and what Rune does |
|---|---|---|---|---|
| Projects in IndexedDB, WebGL 2, compression, clipboard, service worker | yes | yes | yes | |
| Asking to keep projects | answers at once | waits for the person | refuses | The engine. The start page says that projects may be deleted |
| Canvas in a worker | yes | yes | no | The test build. Drawing moves to the page; photo editor, raw files and scopes need it |
| Writing H.264, AV1, VP9 | yes | yes | no | The test build. Rune offers an animated picture or a sequence |
| Writing AAC sound | yes | no | no | The engine in Firefox: Opus in the MP4, said in the dialog. The test build in WebKit |
| Reading AAC, MP3, Opus, FLAC | yes | yes | no | The test build |
| Sound output | yes | yes | no | The test build. The picture plays without it, with a notice |
| Writing WebP | yes | yes | yes | Safari on a Mac or iPhone cannot; Rune then leaves it out |
| Writing AVIF | no | no | no | The engines. Not offered |
| Private files (footage stand-ins, AI models) | yes | yes | no | The test build. AI models go to the database |
| "Save as" dialog | yes | no | no | The engines. The file is downloaded |
| Colour picker for the whole screen | yes | no | no | The engines. The button is not shown |
| WebAssembly under the production policy | yes | yes | yes | Read from the policy |

