import { useQuery } from "@tanstack/react-query";
import { copyPlace } from "../../api/server.ts";
import { useSession } from "../../sync/hooks.ts";
import type { SectionProps } from "../nav.ts";
import { atLeast } from "../permissions.ts";
import { ProjectTable } from "../projects/ProjectTable.tsx";
import { useLocalProjects } from "../projects/useProjects.ts";
import {
  endpoints,
  keys,
  unwrap,
  useCapabilities,
  useClients,
  useOrgProjects,
  useWorkspaces,
} from "../query.ts";
import { href } from "../route.ts";
import { Empty, Load, Page, Section } from "../ui.tsx";
import { ActivityList } from "./activity.tsx";
import { OutOfDate } from "./OutOfDate.tsx";
import { Setup } from "./Setup.tsx";
import { Work } from "./Work.tsx";

interface Step {
  id: string;
  title: string;
  detail: string;
  link: string;
  action: string;
}

/** What is actually waiting on this person. Every entry comes from real data. */
function useAttention({ org }: SectionProps): Step[] {
  const manager = atLeast(org.role, "manager");
  const session = useSession();
  const capabilities = useCapabilities();
  const local = useLocalProjects();
  const projects = useOrgProjects(org.id);
  const clients = useClients(org.id, manager);
  const workspaces = useWorkspaces(org.id);
  const invitations = useQuery({
    queryKey: keys.of(org.id, "invitations"),
    queryFn: () => unwrap(endpoints.invitations.list(org.id)),
    enabled: manager,
  });
  const steps: Step[] = [];
  const ids = new Set(projects.data?.map((p) => p.id));
  for (const p of local.projects) {
    if (p.cloud?.conflict && ids.has(p.cloud.remoteId))
      steps.push({
        id: p.id,
        title: `"${p.name}" has a sync conflict`,
        detail: `Your copy and the ${copyPlace()} copy both changed.`,
        link: href(org.id, "projects"),
        action: "Resolve",
      });
  }
  // First client, first teammate and two-step sign-in are in the setup checklist.
  if (manager && clients.data?.length && workspaces.data?.length === 0)
    steps.push({
      id: "workspace",
      title: "Create a workspace",
      detail: "Projects and shared files live in workspaces.",
      link: href(org.id, "clients"),
      action: "Open clients",
    });
  const pending = invitations.data?.filter((i) => i.status === "pending").length ?? 0;
  if (pending > 0)
    steps.push({
      id: "pending",
      title: `${pending} ${pending === 1 ? "invitation is" : "invitations are"} waiting`,
      detail: "They haven't been accepted yet.",
      link: href(org.id, "team"),
      action: "Review",
    });
  if (session.user && !session.user.email_verified && capabilities.data?.email)
    steps.push({
      id: "verify",
      title: "Verify your email address",
      detail: session.user.email,
      link: href("account", "profile"),
      action: "Verify",
    });
  return steps;
}

export default function Home({ org, id }: SectionProps) {
  const steps = useAttention({ org, id });
  const projects = useOrgProjects(org.id);

  return (
    <Page title={org.name}>
      <div className="bz-tiles">
        {atLeast(org.role, "manager") ? <Setup org={org} /> : null}
        {steps.length > 0 ? (
          <Section title="Needs attention">
            <ul className="bz-steps">
              {steps.map((s) => (
                <li key={s.id}>
                  <span>
                    <span className="bz-primary">{s.title}</span>
                    <small>{s.detail}</small>
                  </span>
                  <a className="btn" href={s.link}>
                    {s.action}
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        <OutOfDate org={org} />
        <Work org={org} />
        <Section title="Recent projects">
          <Load query={projects}>
            {(list) =>
              list.length ? (
                <ProjectTable org={org} projects={list.slice(0, 6)} />
              ) : (
                <Empty
                  title="Nothing to open yet"
                  action={
                    <a className="btn" href={href(org.id, "projects")}>
                      Go to Projects
                    </a>
                  }
                />
              )
            }
          </Load>
        </Section>
        <Section title="Recent activity">
          <ActivityList org={org} />
        </Section>
      </div>
    </Page>
  );
}
