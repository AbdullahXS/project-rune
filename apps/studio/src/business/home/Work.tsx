/** What is on this person's plate: their jobs, what is due, what waits for their answer. */
import { useQuery } from "@tanstack/react-query";
import type { Org } from "../../api/endpoints.ts";
import { useSession } from "../../sync/hooks.ts";
import { atLeast } from "../permissions.ts";
import { keys, production, unwrap } from "../query.ts";
import { href } from "../route.ts";
import { Failed, Section } from "../ui.tsx";
import { isOverdue, STATUS_LABEL, shortDay, today } from "../work.ts";

interface Row {
  id: string;
  to: string;
  title: string;
  note: string;
  late?: boolean;
}

function Rows({
  title,
  query,
  rows,
}: {
  title: string;
  query: { error: unknown; refetch: () => unknown };
  rows: Row[] | undefined;
}) {
  // Sections with nothing in them stay out of the way.
  if (query.error)
    return (
      <Section title={title}>
        <Failed error={query.error as Error} retry={() => void query.refetch()} />
      </Section>
    );
  if (!rows?.length) return null;
  return (
    <Section title={title}>
      <ul className="bz-grants">
        {rows.map((r) => (
          <li key={r.id}>
            <a href={r.to}>{r.title}</a>
            <small data-late={r.late || undefined}>{r.note}</small>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Work({ org }: { org: Org }) {
  const userId = useSession().user?.id ?? "";
  const staff = atLeast(org.role, "viewer");
  const open = (status: string) => status !== "delivered" && status !== "cancelled";
  const mine = useQuery({
    queryKey: keys.of(org.id, "jobs", "mine", userId),
    queryFn: () =>
      unwrap(production.jobs.list(org.id, { assignee_id: userId, sort: "due", limit: 100 })),
    enabled: staff && Boolean(userId),
  });
  const soon = useQuery({
    queryKey: keys.of(org.id, "jobs", "soon"),
    queryFn: () =>
      unwrap(production.jobs.list(org.id, { due_before: today(7), sort: "due", limit: 100 })),
    enabled: staff,
  });
  const waiting = useQuery({
    queryKey: keys.of(org.id, "reviews", "waiting", userId),
    queryFn: async () => {
      const page = await unwrap(production.reviews.list(org.id, { status: "open", limit: 30 }));
      const full = await Promise.all(
        page.items.map((r) => unwrap(production.reviews.get(org.id, r.id))),
      );
      return full.filter((r) => r.reviewers.some((x) => x.user_id === userId && !x.decision));
    },
    enabled: Boolean(userId),
  });
  const requests = useQuery({
    queryKey: keys.of(org.id, "requests", "new"),
    queryFn: () => unwrap(production.requests.list(org.id, { status: "submitted", limit: 8 })),
  });

  const job = (j: { id: string; title: string; status: string; due_date: string | null }) => ({
    id: j.id,
    to: href(org.id, "production", j.id),
    title: j.title,
    note: `${STATUS_LABEL[j.status as keyof typeof STATUS_LABEL]}${
      j.due_date ? ` · due ${shortDay(j.due_date)}` : ""
    }`,
    late: isOverdue(j.due_date, j.status as keyof typeof STATUS_LABEL),
  });

  return (
    <>
      <Rows
        title="Waiting for your review"
        query={waiting}
        rows={waiting.data?.map((r) => ({
          id: r.id,
          to: href(org.id, "reviews", r.id),
          title: r.title,
          note: r.due_date ? `respond by ${shortDay(r.due_date)}` : `round ${r.round}`,
        }))}
      />
      <Rows
        title="Assigned to you"
        query={mine}
        rows={mine.data?.items
          .filter((j) => open(j.status))
          .slice(0, 8)
          .map(job)}
      />
      <Rows
        title="Due within a week"
        query={soon}
        rows={soon.data?.items
          .filter((j) => open(j.status) && j.due_date)
          .slice(0, 8)
          .map(job)}
      />
      <Rows
        title={staff ? "New requests" : "Your open requests"}
        query={requests}
        rows={requests.data?.items.map((r) => ({
          id: r.id,
          to: href(org.id, "production", `request-${r.id}`),
          title: r.title,
          note: r.wanted_by ? `wanted by ${shortDay(r.wanted_by)}` : "not triaged yet",
        }))}
      />
    </>
  );
}
