/** Which events reach you, in the app and by email. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { production, unwrap, useAction, useCapabilities } from "../../business/query.ts";
import { Load, Notice } from "../../business/ui.tsx";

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

export function NotificationSettings() {
  const client = useQueryClient();
  const email = useCapabilities().data?.email;
  const query = useQuery({ queryKey: KEY, queryFn: () => unwrap(production.preferences()) });
  const save = useAction();
  const set = async (kind: string, change: { in_app?: boolean; email?: boolean }) => {
    const done = await save.run(() => production.setPreferences({ [kind]: change }));
    if (done) client.setQueryData(KEY, done.data);
  };
  return (
    <>
      {email === false ? (
        <p className="hint">This server doesn't send email, so only in-app notices arrive.</p>
      ) : null}
      {save.error ? <Notice tone="error">{save.error}</Notice> : null}
      <Load query={query}>
        {(preferences) => (
          <table className="bz-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">In the app</th>
                <th scope="col">Email</th>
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
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${label}: by email`}
                        checked={value.email && email !== false}
                        disabled={email === false}
                        onChange={(e) => void set(kind, { email: e.target.checked })}
                      />
                    </td>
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
