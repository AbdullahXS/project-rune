/** Words and rules shared by production, reviews and deliveries. */

import type { Member, Org, Workspace } from "../api/endpoints.ts";
import type { JobStatus, Priority } from "../api/production.ts";
import { atLeast, editableWorkspaces } from "./permissions.ts";

export const STATUS_LABEL: Record<JobStatus, string> = {
  backlog: "Backlog",
  in_production: "In production",
  in_review: "In review",
  changes_requested: "Changes requested",
  approved: "Approved",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
export const STATUSES = Object.keys(STATUS_LABEL) as JobStatus[];

/** The moves a person may make (backend/app/services/job_states.py). The server has the last word. */
export const MOVES: Record<JobStatus, JobStatus[]> = {
  backlog: ["in_production", "cancelled"],
  in_production: ["backlog", "in_review", "cancelled"],
  in_review: ["in_production", "changes_requested", "approved", "cancelled"],
  changes_requested: ["in_production", "in_review", "cancelled"],
  approved: ["in_review", "changes_requested", "delivered", "cancelled"],
  delivered: ["in_production"],
  cancelled: ["backlog"],
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};
export const PRIORITIES = Object.entries(PRIORITY_LABEL).map(([value, label]) => ({
  value,
  label,
}));

export const REVIEW_STATUS: Record<string, string> = {
  open: "Open",
  approved: "Approved",
  changes_requested: "Changes requested",
  superseded: "Replaced by a newer round",
  cancelled: "Cancelled",
};

/** Production data is internal: everyone but guests. */
export const isStaff = (org: Org) => atLeast(org.role, "viewer");

export const canEdit = (workspaces: Workspace[] | undefined, id: string) =>
  editableWorkspaces(workspaces ?? []).some((w) => w.id === id);

export const memberName = (members: Member[] | undefined, id: string | null | undefined) => {
  const m = members?.find((x) => x.user_id === id);
  return m ? m.display_name || m.email : "Someone";
};

/** A date without a time, shown as written (not shifted by the time zone). */
export function shortDay(day: string | null | undefined): string {
  if (!day) return "—";
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y as number, (m as number) - 1, d).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function today(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export const isOverdue = (due: string | null | undefined, status: JobStatus) =>
  Boolean(due && due < today() && status !== "delivered" && status !== "cancelled");

/** "Name <a@b.co>" or a bare address, one per line or comma. Bad lines are reported. */
export function parsePeople(text: string): {
  people: { name: string; email: string }[];
  bad: string[];
} {
  const people: { name: string; email: string }[] = [];
  const bad: string[] = [];
  for (const line of text.split(/[\n,;]+/).map((l) => l.trim())) {
    if (!line) continue;
    const match = /^(.*?)\s*<([^<>\s]+@[^<>\s]+\.[^<>\s]+)>$/.exec(line);
    const email = match?.[2] ?? (/^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/.test(line) ? line : null);
    if (email) people.push({ email, name: match?.[1] || (email.split("@")[0] as string) });
    else bad.push(line);
  }
  return { people, bad };
}
