# Authentication and limits

Send `Authorization: Bearer <token>` to `/v1`. A token is one of:

- **API key** (`rk_…`), made by an organisation admin. It acts as that person, limited to the
  chosen permissions and, optionally, workspaces. It stops working when it expires or is
  revoked, or when its creator stops being an admin or leaves.
- **Extension token**, issued to the studio for one person and one installed extension. It lives
  five minutes and carries only the permissions the admin accepted.

Session cookies are not accepted on `/v1`, and keys are not accepted elsewhere. Keep keys on
servers: never put one in a web page or a desktop build.

## Permissions

`projects`, `resources`, `requests`, `jobs`: `:read` and `:write`. `workspaces`, `clients`,
`reviews`, `deliveries`: `:read` only. Only `/v1/me` needs none. A permission never gives more than the person behind the token has.
Something you may not see answers `404`, the same as something that does not exist.

## Errors

```json
{ "error": { "code": "missing_scope", "message": "…", "details": null } }
```

Decide on `code`, not on the message. `401` bad or expired token, `403` missing permission,
`402 plan_limit` the organisation's plan is full, `409` conflicting edit, `422` invalid input,
`429` too many requests.

## Pagination

Lists return `{ "items": [], "next_cursor": "…" }`. Pass `cursor` to get the next page; `limit`
is at most 100. Cursors are opaque.

## Retrying writes

Send `Idempotency-Key: <any unique string>` on `POST`. Within 24 hours the same key with the same
request returns the first answer instead of doing the work twice; with a different request it
answers `422 idempotency_key_reuse`. A request that failed leaves the key free. Saving a
document needs no key: a stale `base_revision` answers `409`.

## Rate limits

Per key, per minute (300 by default), and per caller address across all keys (1200). Every answer carries `X-RateLimit-Limit`,
`X-RateLimit-Remaining` and `X-RateLimit-Reset` (seconds); a `429` also carries `Retry-After`.
