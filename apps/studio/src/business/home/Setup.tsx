/** What is left to set up, read from the organisation's own data. Gone once it is all done. */
import { useQuery } from "@tanstack/react-query";
import { Check, Circle } from "lucide-react";
import type { Org } from "../../api/endpoints.ts";
import { endpoints, keys, unwrap } from "../query.ts";
import { href } from "../route.ts";
import { Section } from "../ui.tsx";

export const STEPS: Record<string, { label: string; to: string }> = {
  client: { label: "Add a client", to: "clients" },
  teammate: { label: "Invite a teammate", to: "team" },
  project: { label: "Create a project", to: "projects" },
  resource: { label: "Upload a file", to: "resources" },
  job: { label: "Start a job", to: "production" },
  review: { label: "Open a review", to: "reviews" },
  delivery: { label: "Send a delivery", to: "deliveries" },
};

export function Setup({ org }: { org: Org }) {
  const query = useQuery({
    queryKey: keys.of(org.id, "onboarding"),
    queryFn: () => unwrap(endpoints.onboarding(org.id)),
  });
  const data = query.data;
  if (!data || data.complete) return null;
  const twoStep = data.you.some((s) => s.id === "two_step" && !s.done);
  return (
    <Section title="Getting started">
      <ul className="bz-checklist">
        {data.organisation.map((s) => {
          const step = STEPS[s.id];
          if (!step) return null;
          return (
            <li key={s.id} data-done={s.done || undefined}>
              {s.done ? (
                <Check size={16} strokeWidth={1.5} aria-label="Done" />
              ) : (
                <Circle size={16} strokeWidth={1.5} aria-label="Not yet" />
              )}
              {s.done ? step.label : <a href={href(org.id, step.to)}>{step.label}</a>}
            </li>
          );
        })}
        {twoStep ? (
          <li>
            <Circle size={16} strokeWidth={1.5} aria-label="Not yet" />
            <a href="#/b/account/security">Turn on two-step sign-in</a>
          </li>
        ) : null}
      </ul>
    </Section>
  );
}
