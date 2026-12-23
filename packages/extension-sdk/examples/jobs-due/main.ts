import { connect } from "../../src/bridge.ts";
import { all } from "../../src/client.ts";
import { csv, dueJobs } from "./report.ts";

const root = document.getElementById("app") as HTMLElement;

function element(tag: string, text = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

async function main() {
  const rune = await connect();
  const days = Number(rune.config.days ?? 14);
  const today = new Date().toISOString().slice(0, 10);
  const jobs = dueJobs(await all((query) => rune.api.jobs.list(query), 2000), today, days);
  if (!jobs.length) {
    root.replaceChildren(element("p", `Nothing is due in the next ${days} days.`));
    return;
  }
  const table = element("table");
  for (const job of jobs) {
    const row = element("tr");
    row.append(
      element("td", job.title),
      element("td", job.status.replaceAll("_", " ")),
      element("td", job.due_date as string),
    );
    if ((job.due_date as string) < today) row.className = "late";
    table.append(row);
  }
  const button = element("button", "Download CSV");
  button.addEventListener("click", () => {
    rune.download(`jobs-due-${today}.csv`, "text/csv", csv(jobs, today));
  });
  root.replaceChildren(element("p", `${jobs.length} jobs need attention.`), button, table);
}

main().catch((error: Error) => root.replaceChildren(element("p", error.message)));
