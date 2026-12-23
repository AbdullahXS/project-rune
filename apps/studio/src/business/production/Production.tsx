/** The production desk: queue, board, requests, workload and recurring procedures. */
import { lazy } from "react";
import type { SectionProps } from "../nav.ts";
import { href } from "../route.ts";
import { Page } from "../ui.tsx";
import { isStaff } from "../work.ts";

const Jobs = lazy(() => import("./Jobs.tsx"));
const JobPage = lazy(() => import("./JobPage.tsx"));
const Requests = lazy(() => import("./Requests.tsx"));
const RequestPage = lazy(() => import("./RequestPage.tsx"));
const Workload = lazy(() => import("./Workload.tsx"));
const Procedures = lazy(() => import("./Procedures.tsx"));

const TABS = [
  { id: "queue", label: "Queue" },
  { id: "board", label: "Board" },
  { id: "requests", label: "Requests" },
  { id: "workload", label: "Workload" },
  { id: "procedures", label: "Recurring" },
];
const SUBTITLE: Record<string, string> = {
  queue: "Every job, ordered so the next thing to do is on top.",
  board: "Jobs by where they stand. Move them with the menu on each card.",
  requests: "What people have asked for, waiting to be accepted or answered.",
  workload: "Who has how much, and when it is due.",
  procedures: "Work that comes round again, created for you on schedule.",
};

export default function Production({ org, id }: SectionProps) {
  if (id?.startsWith("request-")) return <RequestPage org={org} requestId={id.slice(8)} />;
  const staff = isStaff(org);
  const tab = !staff
    ? "requests"
    : TABS.some((t) => t.id === id)
      ? (id as string)
      : id
        ? ""
        : "queue";
  if (!tab) return <JobPage org={org} jobId={id as string} />;
  return (
    <Page
      title={staff ? "Production" : "Requests"}
      context={staff ? SUBTITLE[tab] : "Ask the team for work and follow what happens to it."}
    >
      {staff ? (
        <nav className="bz-tabs" aria-label="Production views">
          {TABS.map((t) => (
            <a
              key={t.id}
              href={href(org.id, "production", t.id)}
              aria-current={t.id === tab ? "page" : undefined}
            >
              {t.label}
            </a>
          ))}
        </nav>
      ) : null}
      {tab === "queue" || tab === "board" ? (
        <Jobs key={tab} org={org} board={tab === "board"} />
      ) : null}
      {tab === "requests" ? <Requests org={org} /> : null}
      {tab === "workload" ? <Workload org={org} /> : null}
      {tab === "procedures" ? <Procedures org={org} /> : null}
    </Page>
  );
}
