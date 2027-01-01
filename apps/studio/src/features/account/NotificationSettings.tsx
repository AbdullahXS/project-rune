/** Which events reach you: in the app, and by email where a server sends it. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { localChosen } from "../../api/local.ts";
import { production, unwrap, useAction, useCapabilities } from "../../business/query.ts";
import { Load, Notice } from "../../business/ui.tsx";
import { useSession } from "../../sync/hooks.ts";
import { isOn, obstacle, switchOff, switchOn } from "../notices/push.ts";

const KINDS: Record<string, string> = {
  "job.assigned": "A job is assigned to you",
  "task.assigned": "A task is assigned to you",
  mention: "Someone mentions you",
  "comment.answered": "Someone answers in a thread of yours",
  "review.requested": "You are asked to review",
  "review.decided": "A review is approved or sent back",
  "review.view_missing": "A client link has to be prepared",
  due_soon: "Work of yours is nearly due",
  form_message: "A message from your published site",
  "delivery.sent": "A delivery is sent",
  "delivery.downloaded": "A recipient downloads a delivery",
  "licence.ending": "A licence in a file you sent ends",
  "request.updated": "A request of yours changes",
};
const KEY = ["notification-preferences"];

/** One switch for this browser, or in its place the reason why there is none. */
function WhenClosed() {
  const userId = useSession().user?.id ?? "";
  const server = useCapabilities().data;
  const [on, setOn] = useState(() => isOn(userId));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!server) return null;
  const why =
    obstacle() ?? (server.push_key ? null : "This server sends no notices when Rune is closed.");
  if (why) return <p className="hint">{why}</p>;
  const change = async (wanted: boolean) => {
    setBusy(true);
    setProblem(null);
    if (wanted) setProblem(await switchOn(userId, server.push_key ?? ""));
    else await switchOff().catch(() => setProblem("They could not be switched off. Try again."));
    setOn(isOn(userId));
    setBusy(false);
  };
  return (
    <>
      <label className="bz-row">
        <input
          type="checkbox"
          // biome-ignore lint/a11y/useAriaPropsForRole: a checkbox tells its own state
          role="switch"
          className="sw"
          checked={on}
          disabled={busy}
          onChange={(e) => void change(e.target.checked)}
        />
        On this device, also when Rune is closed
      </label>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
    </>
  );
}

export function NotificationSettings() {
  const client = useQueryClient();
  const email = useCapabilities().data?.email;
  const local = localChosen();
  const query = useQuery({ queryKey: KEY, queryFn: () => unwrap(production.preferences()) });
  const save = useAction();
  const set = async (kind: string, change: { in_app?: boolean; email?: boolean }) => {
    const done = await save.run(() => production.setPreferences({ [kind]: change }));
    if (done) client.setQueryData(KEY, done.data);
  };
  return (
    <>
      {email === false && !local ? (
        <p className="hint">This server doesn't send email, so only in-app notices arrive.</p>
      ) : null}
      {local ? null : <WhenClosed />}
      {save.error ? <Notice tone="error">{save.error}</Notice> : null}
      <Load query={query}>
        {(preferences) => (
          <table className="bz-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">In the app</th>
                {local ? null : <th scope="col">Email</th>}
              </tr>
            </thead>
            <tbody>
              {Object.entries(preferences).map(([kind, value]) => {
                const label = KINDS[kind] ?? kind;
                return (
                  <tr key={kind}>
                    <td>{label}</td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${label}: in the app`}
                        checked={value.in_app}
                        onChange={(e) => void set(kind, { in_app: e.target.checked })}
                      />
                    </td>
                    {local ? null : (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`${label}: by email`}
                          checked={value.email && email !== false}
                          disabled={email === false}
                          onChange={(e) => void set(kind, { email: e.target.checked })}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Load>
    </>
  );
}
