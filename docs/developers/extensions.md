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

## Host contract (for the studio)

Use `createHost` from `@rune/extension-sdk/host`; do not reimplement the checks.

1. `GET /orgs/{org}/extensions` lists installations (`enabled`, `available`, `update`).
2. `GET /orgs/{org}/extensions/{id}/package` returns `{ html, sha256 }`.
3. Create the frame with `sandbox="allow-scripts"` and **nothing else** (never
   `allow-same-origin`, `allow-popups`, `allow-forms`, `allow-downloads` or
   `allow-top-navigation`) and set `srcdoc` to the html. Give it `referrerpolicy="no-referrer"`
   and an accessible `title`. No `allow` attribute.
4. **Before** setting `srcdoc`, call `createHost({ window, frame: () => iframe.contentWindow,
   apiBase, getGrant, onToast, onDownload, onResize })`. `getGrant` is
   `POST /orgs/{org}/extensions/{id}/token`; it is called again when the token is about to
   expire. The token stays in the studio page.
5. Call the returned function and remove the frame on close. A frame cannot be stopped from
   navigating itself: if the iframe fires `load` a second time, disconnect and remove it.
6. A `srcdoc` frame inherits the studio's Content Security Policy. If that policy forbids inline
   scripts, serve a dedicated host page whose policy allows them for the frame only; do not
   loosen the studio's own policy.

Install, update, enable, disable, uninstall and configure are admin actions. Installing needs
`accepted_permissions` equal to the manifest's `permissions` (else `409 consent_required`, with
the list in `details.permissions`); show them to the admin first. An update needs consent only
when it asks for more.

### Messages (protocol 1)

`hello` (frame → parent, `{channel: "rune-extension", type: "hello", versions: [1]}`), then
`welcome` (host → frame, with a `MessagePort`: `{channel, type: "welcome", version: 1,
permissions, config}`), then on the port `{id, method, params}` answered by `{id, ok: true,
result}` or `{id, ok: false, error: {code, message, status?}}`. Methods: `api.request`,
`ui.toast`, `ui.resize`, `file.download`. The host accepts `hello` only from the frame's own
window and only once.

## What the sandbox does not do

A frame that navigates itself can put data in the address it goes to. The meta policy blocks
other network use but not that, so catalogue review is the control: read what an extension does
before listing it.
