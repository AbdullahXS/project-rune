import { useQuery } from "@tanstack/react-query";
import type { Org } from "../../api/endpoints.ts";
import { keys, production, unwrap } from "../query.ts";
import { Empty, Load } from "../ui.tsx";
import { shortDay } from "../work.ts";

export default function Workload({ org }: { org: Org }) {
  const query = useQuery({
    queryKey: keys.of(org.id, "workload"),
    queryFn: () => unwrap(production.jobs.workload(org.id)),
  });
  return (
    <Load query={query}>
      {(people) =>
        people.length === 0 ? (
          <Empty title="Nobody has open work">
            Assign jobs or tasks to people and the load shows here.
          </Empty>
        ) : (
          <table className="bz-table">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Open jobs</th>
                <th scope="col">Open tasks</th>
                <th scope="col">Overdue</th>
                <th scope="col" className="bz-wide">
                  Coming due, by week
                </th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.user_id}>
                  <td>
                    <span className="bz-primary">{p.display_name || "Unnamed"}</span>
                  </td>
                  <td>{p.open_jobs}</td>
                  <td>{p.open_tasks}</td>
                  <td data-late={p.overdue_jobs + p.overdue_tasks > 0 || undefined}>
                    {p.overdue_jobs + p.overdue_tasks}
                  </td>
                  <td className="bz-wide">
                    <ul className="bz-chips">
                      {p.weeks.map((w) => (
                        <li key={w.week ?? "none"}>
                          {w.week ? `w/c ${shortDay(w.week)}` : "No date"}: {w.jobs + w.tasks}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      }
    </Load>
  );
}
