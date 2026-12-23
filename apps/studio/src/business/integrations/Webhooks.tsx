import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { Button, Dialog, MenuItem, TextField } from "../../ui/primitives.tsx";
import { endpoints, keys, unwrap, useAction } from "../query.ts";
import { Check, ConfirmDialog, Empty, FormDialog, Load, More, Notice, Tools } from "../ui.tsx";
import { Secret } from "./Secret.tsx";

type Hook = { id: string; url: string; events: string[]; description: string; active: boolean };

const when = (iso: string) => new Date(iso).toLocaleString();

function Editor({
  org,
  hook,
  onClose,
  onSecret,
}: {
  org: Org;
  hook: Hook | null;
  onClose: () => void;
  onSecret: (secret: string) => void;
}) {
  const events = useQuery({
    queryKey: keys.of(org.id, "webhook-events"),
    queryFn: () => unwrap(endpoints.integrations.events(org.id)),
  });
  const save = useAction(keys.of(org.id, "webhooks"));
  const [url, setUrl] = useState(hook?.url ?? "");
  const [description, setDescription] = useState(hook?.description ?? "");
  const [chosen, setChosen] = useState(hook?.events ?? []);
  return (
    <FormDialog
      title={hook ? "Edit webhook" : "New webhook"}
      submitLabel="Save"
      onClose={onClose}
      canSubmit={Boolean(url.trim()) && chosen.length > 0}
      onSubmit={async () => {
        const body = { url: url.trim(), events: chosen, description: description.trim() };
        if (hook) {
          const r = await endpoints.integrations.updateWebhook(org.id, hook.id, body);
          if (!r.ok) return errorMessage(r.error);
          await save.run(async () => r);
        } else {
          const r = await endpoints.integrations.createWebhook(org.id, body);
          if (!r.ok) return errorMessage(r.error);
          await save.run(async () => r);
          onSecret(r.data.secret);
        }
        return null;
      }}
    >
      <TextField label="URL" type="url" value={url} onChange={setUrl} autoFocus maxLength={2000} />
      <TextField label="Description" value={description} onChange={setDescription} />
      <fieldset className="bz-fieldset">
        <legend>Events</legend>
        <div className="bz-checks">
          {events.data?.map((e) => (
            <Check
              key={e.name}
              label={e.description}
              checked={chosen.includes(e.name)}
              onChange={(on) =>
                setChosen((c) => (on ? [...c, e.name] : c.filter((x) => x !== e.name)))
              }
            />
          ))}
        </div>
      </fieldset>
    </FormDialog>
  );
}

function Deliveries({ org, hook, onClose }: { org: Org; hook: Hook; onClose: () => void }) {
  const key = keys.of(org.id, "webhook-deliveries", hook.id);
  const query = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) =>
      unwrap(endpoints.integrations.deliveries(org.id, hook.id, pageParam || undefined)),
    initialPageParam: "",
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    refetchInterval: 4000,
  });
  const action = useAction(key);
  const items = query.data?.pages.flatMap((p) => p.items);
  return (
    <Dialog title="Deliveries" isOpen onOpenChange={(o) => !o && onClose()}>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={{ ...query, data: items }}>
        {(list) =>
          list.length === 0 ? (
            <p className="hint">None yet</p>
          ) : (
            <ul className="bz-grants bz-scrolls">
              {list.map((d) => (
                <li key={d.id}>
                  <span>
                    {d.event}
                    <small>
                      {d.status}
                      {d.response_status ? ` · ${d.response_status}` : ""} · {when(d.created_at)}
                      {d.error ? ` · ${d.error}` : ""}
                    </small>
                  </span>
                  <Button
                    variant="ghost"
                    aria-label={`Redeliver ${d.event}`}
                    onPress={() =>
                      void action.run(() => endpoints.integrations.redeliver(org.id, hook.id, d.id))
                    }
                  >
                    Redeliver
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </Load>
      {query.hasNextPage ? (
        <Button onPress={() => void query.fetchNextPage()}>Load more</Button>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}

export default function Webhooks({ org }: { org: Org }) {
  const query = useQuery({
    queryKey: keys.of(org.id, "webhooks"),
    queryFn: () => unwrap(endpoints.integrations.webhooks(org.id)),
  });
  const action = useAction(keys.of(org.id, "webhooks"));
  const [editing, setEditing] = useState<Hook | null | undefined>(undefined);
  const [watching, setWatching] = useState<Hook | null>(null);
  const [removing, setRemoving] = useState<Hook | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  return (
    <>
      <Tools>
        <Button variant="primary" onPress={() => setEditing(null)}>
          New webhook
        </Button>
      </Tools>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={query}>
        {(list) =>
          list.length === 0 ? (
            <Empty title="No webhooks" />
          ) : (
            <table className="bz-table">
              <thead>
                <tr>
                  <th scope="col">Endpoint</th>
                  <th scope="col">On</th>
                  <th scope="col">
                    <span className="bz-sr">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((h) => (
                  <tr key={h.id}>
                    <td>
                      <button
                        type="button"
                        className="bz-textbutton"
                        onClick={() => setWatching(h)}
                      >
                        {h.url}
                      </button>
                      <small>{h.events.join(", ")}</small>
                      {h.disabled_reason ? (
                        <small className="field-error">{h.disabled_reason}</small>
                      ) : null}
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        // biome-ignore lint/a11y/useAriaPropsForRole: a checkbox tells its own state
                        role="switch"
                        className="bz-switchbox"
                        aria-label={`Send to ${h.url}`}
                        checked={h.active}
                        onChange={(e) => {
                          const active = e.target.checked;
                          void action.run(() =>
                            endpoints.integrations.updateWebhook(org.id, h.id, { active }),
                          );
                        }}
                      />
                    </td>
                    <td className="bz-cell-actions">
                      <More label={`More for ${h.url}`}>
                        <MenuItem
                          id="test"
                          onAction={async () => {
                            const sent = await action.run(() =>
                              endpoints.integrations.testWebhook(org.id, h.id),
                            );
                            if (sent) setWatching(h);
                          }}
                        >
                          Send test
                        </MenuItem>
                        <MenuItem id="log" onAction={() => setWatching(h)}>
                          Deliveries
                        </MenuItem>
                        <MenuItem id="edit" onAction={() => setEditing(h)}>
                          Edit
                        </MenuItem>
                        <MenuItem
                          id="rotate"
                          onAction={async () => {
                            const made = await action.run(() =>
                              endpoints.integrations.rotateSecret(org.id, h.id),
                            );
                            if (made) setSecret(made.data.secret);
                          }}
                        >
                          New secret
                        </MenuItem>
                        <MenuItem id="delete" onAction={() => setRemoving(h)}>
                          Delete
                        </MenuItem>
                      </More>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
      </Load>
      {editing !== undefined ? (
        <Editor
          org={org}
          hook={editing}
          onClose={() => setEditing(undefined)}
          onSecret={setSecret}
        />
      ) : null}
      {watching ? <Deliveries org={org} hook={watching} onClose={() => setWatching(null)} /> : null}
      {secret ? (
        <Secret
          title="Signing secret"
          label="Signing secret"
          value={secret}
          onClose={() => setSecret(null)}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title="Delete webhook?"
          body={<p>{removing.url} stops receiving events.</p>}
          confirmLabel="Delete"
          onConfirm={async () => {
            await action.run(() => endpoints.integrations.removeWebhook(org.id, removing.id));
            return null;
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </>
  );
}
