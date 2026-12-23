import type { Job } from "../../src/client.ts";

const DONE = ["delivered", "cancelled", "approved"];

/** Open jobs that are overdue or due within `days`, soonest first. */
export function dueJobs(jobs: Job[], today: string, days: number): Job[] {
  const last = new Date(`${today}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() + days);
  const limit = last.toISOString().slice(0, 10);
  return jobs
    .filter((job) => job.due_date && job.due_date <= limit && !DONE.includes(job.status))
    .sort((a, b) => (a.due_date as string).localeCompare(b.due_date as string));
}

/** A cell a spreadsheet will not run as a formula. */
export function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function csv(jobs: Job[], today: string): string {
  const rows = jobs.map((job) => [
    job.title,
    job.status.replaceAll("_", " "),
    job.priority,
    job.due_date as string,
    (job.due_date as string) < today ? "overdue" : "",
  ]);
  return [["Job", "Status", "Priority", "Due", "Note"], ...rows]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
