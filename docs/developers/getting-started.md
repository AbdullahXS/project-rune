# Getting started

Rune can be extended in three ways:

| You want to | Use |
| --- | --- |
| Read or change data from your own server or script | the [public API](api-reference.md) with an API key |
| Be told when something happens | [webhooks](webhooks.md) |
| Add a tool inside the studio | an [extension](extensions.md) |

## First call

1. As an organisation admin, create a key (`POST /orgs/{org_id}/api-keys`, or the API keys
   screen). Give it only the permissions you need. The key is shown once.
2. Call the API:

```sh
curl -H "Authorization: Bearer $RUNE_KEY" https://your-rune-host/v1/me
curl -H "Authorization: Bearer $RUNE_KEY" https://your-rune-host/v1/jobs?status=backlog
```

## TypeScript

`packages/extension-sdk` has a typed client that works on a server:

```ts
import { all, createClient, keyTransport } from "@rune/extension-sdk";

const rune = createClient(keyTransport("https://your-rune-host", process.env.RUNE_KEY!));
const jobs = await all((query) => rune.jobs.list(query));
```
