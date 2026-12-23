/** How the organisation connects to other tools: extensions, API keys and webhooks. */
import { lazy, Suspense } from "react";
import type { SectionProps } from "../nav.ts";
import { atLeast } from "../permissions.ts";
import { href } from "../route.ts";
import { Loading, Page } from "../ui.tsx";

const Extensions = lazy(() => import("./Extensions.tsx"));
const ApiKeys = lazy(() => import("./ApiKeys.tsx"));
const Webhooks = lazy(() => import("./Webhooks.tsx"));
const Connections = lazy(() => import("./Connections.tsx"));

export default function Integrations({ org, id }: SectionProps) {
  const admin = atLeast(org.role, "admin");
  const tab = admin && ["keys", "webhooks", "connections"].includes(id ?? "") ? id : "extensions";
  return (
    <Page
      title="Integrations"
      views={
        admin ? (
          <nav className="bz-tabs" aria-label="Integration views">
            {[
              ["extensions", "Extensions"],
              ["connections", "Connections"],
              ["keys", "API keys"],
              ["webhooks", "Webhooks"],
            ].map(([key, label]) => (
              <a
                key={key}
                href={href(org.id, "integrations", key as string)}
                aria-current={tab === key ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </nav>
        ) : null
      }
    >
      <Suspense fallback={<Loading />}>
        {tab === "extensions" ? <Extensions org={org} /> : null}
        {tab === "connections" ? <Connections org={org} /> : null}
        {tab === "keys" ? <ApiKeys org={org} /> : null}
        {tab === "webhooks" ? <Webhooks org={org} /> : null}
      </Suspense>
    </Page>
  );
}
