# Webhooks

Admins add an HTTPS endpoint and choose events (`GET /orgs/{org_id}/webhooks/events` lists
them). Each delivery is a `POST` with this body:

```json
{
  "id": "7c0c…",
  "type": "job.created",
  "created_at": "2026-12-23T10:00:00+00:00",
  "organisation_id": "…",
  "data": { "object_type": "job", "object_id": "…", "workspace_id": "…" }
}
```

Payloads carry ids only. Fetch details from `/v1` with your key.

Headers: `Rune-Event`, `Rune-Delivery`, `Rune-Signature`.

## Verify the signature

`Rune-Signature: t=<unix seconds>,v1=<hex>`. The value is HMAC-SHA256 of `<t>.<raw body>` with
your signing secret. Compare in constant time and refuse timestamps older than five minutes.
While a secret is being rotated there are two `v1` values for 24 hours; accept either.

```ts
import { verifyWebhook } from "@rune/extension-sdk";

const genuine = await verifyWebhook(secret, request.headers["rune-signature"], rawBody);
```

## Delivery rules

- Answer `2xx` within 10 seconds; do slow work afterwards.
- Anything else, including a redirect, is a failure and is retried with growing delays, up to 8
  attempts. Delivery is at least once and unordered: deduplicate on `id`.
- After 20 failed attempts in a row the endpoint is switched off; switch it on again once fixed.
- Admins can see the delivery log, send a test event and redeliver.
- The address must be public HTTPS on port 443 or 8443. Private, loopback, link-local and cloud
  metadata addresses are refused, checked again at every delivery.
