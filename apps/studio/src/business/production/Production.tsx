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
      views={
        staff ? (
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
        ) : null
      }
    >
      {tab === "queue" || tab === "board" ? (
        <Jobs key={tab} org={org} board={tab === "board"} />
      ) : null}
      {tab === "requests" ? <Requests org={org} /> : null}
      {tab === "workload" ? <Workload org={org} /> : null}
      {tab === "procedures" ? <Procedures org={org} /> : null}
    </Page>
  );
}
