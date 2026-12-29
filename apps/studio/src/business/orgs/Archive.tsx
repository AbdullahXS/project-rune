/** Everything the organisation has here, in one file to take away. Made on the server. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { Takeout } from "../../api/production.ts";
import { Button } from "../../ui/primitives.tsx";
import { saveBlob } from "../parts.tsx";
import { keys, production, unwrap, useAction } from "../query.ts";
import { ConfirmDialog, formatBytes, formatDate, Load, Notice } from "../ui.tsx";

const NOTE: Record<Takeout["status"], string> = {
  waiting: "Being made. You can leave this page.",
  ready: "",
  failed: "This one couldn't be made",
};

export function Archives({ org, removable = true }: { org: Org; removable?: boolean }) {
  const key = keys.of(org.id, "takeouts");
  const query = useQuery({
    queryKey: key,
    queryFn: () => unwrap(production.takeouts.list(org.id)),
    refetchInterval: (q) => (q.state.data?.some((t) => t.status === "waiting") ? 2000 : false),
  });
  const action = useAction(key);
  const [saving, setSaving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Takeout | null>(null);

  const save = async (t: Takeout) => {
    setSaving(t.id);
    setProblem(null);
    const r = await production.takeouts.file(org.id, t.id);
    if (r.ok) await saveBlob(r.data, `${org.name} ${t.created_at.slice(0, 10)}.zip`);
    else setProblem(errorMessage(r.error));
    setSaving(null);
  };

  return (
    <>
      <p>
        Projects, library, delivered files and records in one .zip. Each project opens again in
        Rune.
      </p>
      {action.error || problem ? <Notice tone="error">{action.error ?? problem}</Notice> : null}
      <Load query={query}>
        {(list) => (
          <>
            {list.length ? (
              <ul className="bz-list" aria-label="Archives">
                {list.map((t) => (
                  <li key={t.id}>
                    <div>
                      <span className="bz-primary">{formatDate(t.created_at)}</span>
                      <small>
                        {t.status === "ready"
                          ? [
                              formatBytes(t.bytes),
                              t.expires_at ? `here until ${formatDate(t.expires_at)}` : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : NOTE[t.status]}
                      </small>
                    </div>
                    {t.status === "ready" ? (
                      <Button
                        aria-label={`Download the archive of ${formatDate(t.created_at)}`}
                        isDisabled={saving !== null}
                        onPress={() => void save(t)}
                      >
                        {saving === t.id ? "Downloading…" : "Download"}
                      </Button>
                    ) : null}
                    {!removable || t.status === "waiting" ? null : (
                      <Button
                        variant="ghost"
                        aria-label={`Remove the archive of ${formatDate(t.created_at)}`}
                        isDisabled={action.busy || saving !== null}
                        onPress={() => setRemoving(t)}
                      >
                        Remove
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            <Button
              isDisabled={action.busy || list.some((t) => t.status === "waiting")}
              onPress={() => void action.run(() => production.takeouts.ask(org.id))}
            >
              Make an archive
            </Button>
          </>
        )}
      </Load>
      {removing ? (
        <ConfirmDialog
          title="Remove this archive?"
          body={<p>Only the .zip goes. You can make another one.</p>}
          confirmLabel="Remove"
          onConfirm={async () => {
            await action.run(() => production.takeouts.remove(org.id, removing.id));
            return null;
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </>
  );
}
