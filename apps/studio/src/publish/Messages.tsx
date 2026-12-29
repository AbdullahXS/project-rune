/** What visitors sent through the site's forms. Their words are only ever shown as text. */
import { useCallback, useEffect, useState } from "react";
import { getPlatform } from "../platform/index.ts";
import { Button } from "../ui/primitives.tsx";
import { type Change, type Inbox, publishing, refusal } from "./api.ts";

const KEEP = [30, 90, 180, 365] as const;
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function Messages({
  id,
  onChange,
}: {
  id: string;
  onChange: (change: Change) => Promise<void>;
}) {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(
    async (more?: Inbox) => {
      const r = await publishing.messages(id, more?.messages.length ?? 0);
      if (!r.ok) return setError(refusal(r.error));
      setError(null);
      setInbox(more ? { ...r.data, messages: [...more.messages, ...r.data.messages] } : r.data);
    },
    [id],
  );
  useEffect(() => void load(), [load]);

  const remove = async (message?: string) => {
    setConfirming(false);
    const r = await publishing.removeMessages(id, message);
    if (!r.ok) setError(refusal(r.error));
    await load();
  };
  const save = async () => {
    const r = await publishing.exportMessages(id);
    if (!r.ok) return setError(refusal(r.error));
    await getPlatform().files.save(r.data, "messages.csv");
  };

  if (!inbox) return <p role="status">{error ?? "Loading…"}</p>;
  return (
    <>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <label className="publish-check">
        Keep
        <select
          className="input"
          value={inbox.keep_days}
          onChange={(e) => {
            const message_days = Number(e.target.value) as (typeof KEEP)[number];
            void onChange({ message_days }).then(() => load());
          }}
        >
          {KEEP.map((days) => (
            <option key={days} value={days}>{`${days} days`}</option>
          ))}
        </select>
      </label>
      {inbox.full ? (
        <p className="field-error" role="status">
          Full: new messages are refused until you delete some
        </p>
      ) : null}
      {inbox.total === 0 ? <p className="publish-muted">No messages</p> : null}
      <ul className="publish-messages" aria-label="Messages">
        {inbox.messages.map((m) => (
          <li key={m.id}>
            <div>
              <small>{`${when(m.created_at)} · ${m.page}`}</small>
              <Button
                variant="ghost"
                aria-label={`Delete message of ${when(m.created_at)}`}
                onPress={() => void remove(m.id)}
              >
                Delete
              </Button>
            </div>
            <dl>
              {m.answers.map((a, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: two fields may share a label
                <div key={i}>
                  <dt>{a.label}</dt>
                  <dd dir="auto">{a.value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      {inbox.messages.length < inbox.total ? (
        <Button variant="ghost" onPress={() => void load(inbox)}>
          More
        </Button>
      ) : null}
      {inbox.total ? (
        <div className="publish-row">
          <Button variant="ghost" onPress={() => void save()}>
            Export CSV
          </Button>
          <Button
            variant="danger"
            onPress={() => (confirming ? void remove() : setConfirming(true))}
          >
            {confirming ? `Confirm: delete ${inbox.total}` : "Delete all"}
          </Button>
        </div>
      ) : null}
    </>
  );
}
