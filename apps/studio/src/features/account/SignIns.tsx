/** Recent tries at this account. A place is shown by the beginning of its address only. */
import { useQuery } from "@tanstack/react-query";
import { production, unwrap } from "../../business/query.ts";
import { Empty, Load } from "../../business/ui.tsx";
import { deviceName } from "./device.ts";

const HOW: Record<string, string> = {
  password: "Password",
  code: "Password and code",
  sso: "Sign-in service",
  register: "Account created",
  reset: "Password reset",
};
const time = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function SignIns() {
  const query = useQuery({
    queryKey: ["sign-ins"],
    queryFn: () => unwrap(production.signIns()),
  });
  return (
    <Load query={query}>
      {(list) =>
        list.length === 0 ? (
          <Empty title="No sign-ins in the last 90 days" />
        ) : (
          <table className="bz-table">
            <caption className="bz-sr">Recent sign-ins</caption>
            <thead>
              <tr>
                <th scope="col">Device</th>
                <th scope="col" className="bz-wide">
                  Network
                </th>
                <th scope="col">When</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id}>
                  <td>
                    <span className="bz-primary">{deviceName(s.user_agent)}</span>
                    <small>
                      {s.ok ? "" : <strong className="bz-failed">Refused · </strong>}
                      {HOW[s.method] ?? s.method}
                    </small>
                  </td>
                  <td className="bz-wide">{s.network || "Unknown"}</td>
                  <td>
                    <time dateTime={s.created_at}>{time(s.created_at)}</time>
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
