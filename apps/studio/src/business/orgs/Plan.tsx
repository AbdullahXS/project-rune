/** What the organisation's plan allows and how much of it is used. No prices are shown here. */

import { useQuery } from "@tanstack/react-query";
import type { Org } from "../../api/endpoints.ts";
import { localChosen } from "../../api/local.ts";
import { visit } from "../../api/server.ts";
import { Button } from "../../ui/primitives.tsx";
import { endpoints, keys, unwrap, useAction } from "../query.ts";
import { formatBytes, formatDate, Load, Notice, Section } from "../ui.tsx";

const LIMITS: Record<string, string> = {
  members: "Members",
  clients: "Clients",
  storage_bytes: "Storage",
  extensions: "Extensions",
};

export default function Plan({ org }: { org: Org }) {
  const plan = useQuery({
    queryKey: keys.of(org.id, "plan"),
    queryFn: () => unwrap(endpoints.billing.plan(org.id)),
  });
  const storage = useQuery({
    queryKey: keys.of(org.id, "storage-usage"),
    queryFn: () => unwrap(endpoints.storageUsage(org.id)),
  });
  const action = useAction();

  const go = async (send: () => ReturnType<typeof endpoints.billing.portal>) => {
    const r = await action.run(send);
    if (r) await visit(r.data.url);
  };

  return (
    <Section title="Plan">
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={plan}>
        {({ plan: name, usage, billing }) => (
          <>
            <dl className="bz-facts">
              <dt>Plan</dt>
              <dd className="bz-capital">{name}</dd>
              {Object.entries(usage).map(([key, u]) => {
                const show = key === "storage_bytes" ? formatBytes : String;
                return (
                  <div key={key} className="bz-contents">
                    <dt>{LIMITS[key] ?? key}</dt>
                    <dd>
                      {show(u.used)}
                      {u.max === null || u.max === undefined ? "" : ` of ${show(u.max)}`}
                    </dd>
                  </div>
                );
              })}
              {storage.data ? (
                <>
                  <dt>Library files</dt>
                  <dd>{storage.data.files}</dd>
                </>
              ) : null}
              {billing.current_period_end ? (
                <>
                  <dt>Current period ends</dt>
                  <dd>{formatDate(billing.current_period_end)}</dd>
                </>
              ) : null}
            </dl>
            {billing.grace_until ? (
              <Notice tone="error">
                Payment is overdue. The plan stays until {formatDate(billing.grace_until)}.
              </Notice>
            ) : null}
            {!billing.configured ? (
              localChosen() ? null : (
                <p className="hint">Billing isn't set up on this server.</p>
              )
            ) : billing.can_manage ? (
              <div className="bz-row">
                {billing.status ? (
                  <Button onPress={() => void go(() => endpoints.billing.portal(org.id))}>
                    Manage billing
                  </Button>
                ) : (
                  billing.purchasable.map((p) => (
                    <Button
                      key={p}
                      onPress={() =>
                        void go(() => endpoints.billing.checkout(org.id, p as "team" | "business"))
                      }
                    >
                      Choose {p === "team" ? "Team" : "Business"}
                    </Button>
                  ))
                )}
              </div>
            ) : null}
          </>
        )}
      </Load>
    </Section>
  );
}
