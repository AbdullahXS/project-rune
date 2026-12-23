# Extensions

An extension is one self-contained HTML file that runs in the person's browser, in a sandboxed
frame. The server never runs extension code. Only extensions listed in the catalogue in this
repository (`backend/app/extensions/catalogue.json`, with a SHA-256 of each package) can be
installed.

## Manifest

The schema is `packages/extension-sdk/manifest.schema.json`.

| Field | Meaning |
| --- | --- |
| `identifier` | reverse-dotted id, such as `rune.jobs-due` |
| `publisher`, `name`, `description` | shown before installing |
| `version` | `MAJOR.MINOR.PATCH` |
| `appVersion` | range of application versions, such as `>=0.1.0 <1.0.0` |
| `entryPoint` | the HTML file |
| `permissions` | API permissions; the admin must accept exactly these |
| `modules` | where it belongs in the studio |
| `configuration` | typed settings: `string`, `number`, `boolean`, `select`, `secret` |

`secret` settings are stored encrypted, never returned by the API and never given to the frame.

## Writing one

```ts
import { connect } from "@rune/extension-sdk";

const rune = await connect();
const { items } = await rune.api.jobs.list();
await rune.toast(`${items.length} jobs`);
```

`rune` has `permissions`, `config`, `api`, `can(scope)`, `toast`, `resize(height)` and
`download(name, mime, text)` (CSV, plain text or JSON). The frame has no network access, no
storage and no cookies: everything goes through the host.

See `packages/extension-sdk/examples/`. `pnpm --filter @rune/extension-sdk examples` builds them
into the catalogue; review the changed files before committing them.

## Publishing

Add the built file to `backend/app/extensions/packages/` and an entry to `catalogue.json` with
its manifest and hash, in a reviewed pull request. Keep older versions listed (oldest first) if
installations should stay on them until an admin updates. To stop an extension everywhere set
`"killed": true`, or set `DISABLED_EXTENSIONS=id1,id2` on a server.

## Where extension code runs

The Studio's policy forbids inline scripts, and stays that way. A package therefore runs in a page
of its own, `/extension-frame.html`, which has its own `Content-Security-Policy`:

```
sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';
img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';
frame-ancestors 'self'
```

The page takes one package, from its parent only, and writes it into itself. `sandbox` in the
header keeps it without an origin even if somebody opens it directly. The line in
`infrastructure/Caddyfile` is the single source: the Vite dev and preview servers and the desktop
app read it. Any other web server in front of the Studio must send the same header on this path,
and only this path. The service worker never answers for it.

In the desktop app the same page comes from a scheme of its own
(`http://rune-ext.localhost` on Windows), which is the only addition to the app's `frame-src`.

## Host contract (for the studio)

Use `createHost` from `@rune/extension-sdk/host`; do not reimplement the checks.

1. `GET /orgs/{org}/extensions` lists installations (`enabled`, `available`, `update`).
2. `GET /orgs/{org}/extensions/{id}/package` returns `{ html, sha256 }`.
3. Render an empty `<iframe>` with an accessible `title`: no `src`, `srcdoc` or `allow`.
4. Pass it to the host, which does the rest:

```ts
const disconnect = createHost({
  iframe,                       // the element
  package: { html, sha256 },    // step 2
  apiBase,                      // "/api" or an absolute URL
  getGrant,                     // POST /orgs/{org}/extensions/{id}/token
  onToast, onDownload, onResize,
  onError,                      // show error.message; the frame is already disconnected
});
```

5. Call `disconnect()` before removing the iframe.

The host sets `sandbox="allow-scripts"` and nothing else, checks the package against its hash,
loads it, keeps the token in the Studio page, and checks every call. `getGrant` is called again
when the token is about to expire. `onError` codes: `integrity` (hash mismatch), `load_failed`
(no connection within 15 seconds), `navigated` (the frame reloaded or went elsewhere),
`host_error` (no token). Checking the hash needs a secure context: HTTPS or localhost.

Install, update, enable, disable, uninstall and configure are admin actions. Installing needs
`accepted_permissions` equal to the manifest's `permissions` (else `409 consent_required`, with
the list in `details.permissions`); show them to the admin first. An update needs consent only
when it asks for more.

### Messages (protocol 1)

Frame page → parent `{channel: "rune-extension", type: "ready"}`; host → frame page
`{channel, type: "load", html}`. Then the extension sends `{channel, type: "hello",
versions: [1]}` and gets `welcome` with a `MessagePort`: `{channel, type: "welcome",
version: 1, permissions, config}`. On the port: `{id, method, params}`, answered by
`{id, ok: true, result}` or `{id, ok: false, error: {code, message, status?}}`. Methods:
`api.request`, `ui.toast`, `ui.resize`, `file.download`. The host listens only to the frame's own
window and welcomes it once.

## What has been tested

- `apps/studio/e2e/extension-sandbox.spec.ts` (Chromium, the production headers): both examples
  work; a hostile package cannot read the app's DOM, storage or cookies, make any network
  request, open a window, navigate the app or its own frame elsewhere, or use a call it was not
  granted. Run: `pnpm exec playwright test -c e2e/extension-sandbox.playwright.config.ts`.
- `pnpm --filter @rune/desktop check:extensions` (the real Windows shell): the frame, and a
  blank frame it creates, cannot reach any backend command. WebView2 gets Tauri's scripts in every
  frame, so `window.__TAURI_INTERNALS__` exists there; it leads nowhere because the policy blocks
  the request to the backend and WebView2 does not deliver a subframe's messages to it. Run this
  again after upgrading Tauri.

Not tested: Firefox, Safari, macOS and Linux shells.

## What the sandbox does not do

- **WebRTC.** Browsers do not apply the policy to WebRTC connections, so a package could send
  data out that way (for example in a STUN server name). No standard setting closes this in
  Chromium today.
- It does not stop a package from using the processor or memory heavily.

Catalogue review is the control for both: read what an extension does before listing it.
