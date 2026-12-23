import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { Button, MenuItem, TextField } from "../../ui/primitives.tsx";
import { endpoints, keys, unwrap, useAction, useWorkspaces } from "../query.ts";
import {
  Check,
  ConfirmDialog,
  Empty,
  FormDialog,
  formatDate,
  Load,
  More,
  Notice,
  Select,
  Tools,
} from "../ui.tsx";
import { Secret } from "./Secret.tsx";
import { describeScope } from "./scopes.ts";

function NewKey({
  org,
  onClose,
  onMade,
}: {
  org: Org;
  onClose: () => void;
  onMade: (token: string) => void;
}) {
  const scopes = useQuery({
    queryKey: keys.of(org.id, "scopes"),
    queryFn: () => unwrap(endpoints.integrations.scopes(org.id)),
  });
  const workspaces = useWorkspaces(org.id);
  const save = useAction(keys.of(org.id, "api-keys"));
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [limited, setLimited] = useState(false);
  const [places, setPlaces] = useState<string[]>([]);
  const [days, setDays] = useState("90");
  const toggle = (list: string[], id: string, on: boolean) =>
    on ? [...list, id] : list.filter((x) => x !== id);
  return (
    <FormDialog
      title="New API key"
      submitLabel="Create"
      onClose={onClose}
      canSubmit={Boolean(name.trim()) && chosen.length > 0 && (!limited || places.length > 0)}
      onSubmit={async () => {
        const r = await endpoints.integrations.createKey(org.id, {
          name: name.trim(),
          scopes: chosen,
          workspace_ids: limited ? places : null,
          expires_in_days: days ? Number(days) : null,
        });
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        onMade(r.data.token);
        return null;
      }}
    >
      <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={100} />
      <fieldset className="bz-fieldset">
        <legend>Permissions</legend>
        <div className="bz-checks">
          {scopes.data?.map((s) => (
            <Check
              key={s.name}
              label={s.description}
              checked={chosen.includes(s.name)}
              onChange={(on) => setChosen((c) => toggle(c, s.name, on))}
            />
          ))}
        </div>
      </fieldset>
      <Check label="Only some workspaces" checked={limited} onChange={setLimited} />
      {limited ? (
        <fieldset className="bz-fieldset">
          <legend>Workspaces</legend>
          <div className="bz-checks">
            {workspaces.data?.map((w) => (
              <Check
                key={w.id}
                label={w.name}
                checked={places.includes(w.id)}
                onChange={(on) => setPlaces((p) => toggle(p, w.id, on))}
              />
            ))}
          </div>
        </fieldset>
      ) : null}
      <Select
        label="Expires"
        value={days}
        onChange={setDays}
        options={[
          { value: "30", label: "In 30 days" },
          { value: "90", label: "In 90 days" },
          { value: "365", label: "In a year" },
          { value: "", label: "Never" },
        ]}
      />
    </FormDialog>
  );
}

export default function ApiKeys({ org }: { org: Org }) {
  const query = useQuery({
    queryKey: keys.of(org.id, "api-keys"),
    queryFn: () => unwrap(endpoints.integrations.keys(org.id)),
  });
  const action = useAction(keys.of(org.id, "api-keys"));
  const [creating, setCreating] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<{ id: string; name: string } | null>(null);
  return (
    <>
      <Tools>
        <Button variant="primary" onPress={() => setCreating(true)}>
          New key
        </Button>
      </Tools>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={query}>
        {(list) =>
          list.length === 0 ? (
            <Empty title="No API keys" />
          ) : (
            <table className="bz-table">
              <thead>
                <tr>
                  <th scope="col">Key</th>
                  <th scope="col" className="bz-wide">
                    Permissions
                  </th>
                  <th scope="col" className="bz-wide">
                    Last used
                  </th>
                  <th scope="col">Expires</th>
                  <th scope="col">
                    <span className="bz-sr">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((k) => (
                  <tr key={k.id} data-muted={k.revoked_at ? true : undefined}>
                    <td>
                      <span className="bz-primary">{k.name}</span>
                      <small>
                        <code>{k.prefix}…</code>
                      </small>
                    </td>
                    <td className="bz-wide">{k.scopes.map(describeScope).join(", ")}</td>
                    <td className="bz-wide">
                      {k.last_used_at ? formatDate(k.last_used_at) : null}
                    </td>
                    <td>
                      {k.revoked_at ? "Revoked" : k.expires_at ? formatDate(k.expires_at) : "Never"}
                    </td>
                    <td className="bz-cell-actions">
                      {k.revoked_at ? null : (
                        <More label={`More for ${k.name}`}>
                          <MenuItem id="revoke" onAction={() => setRevoking(k)}>
                            Revoke
                          </MenuItem>
                        </More>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
      </Load>
      {creating ? <NewKey org={org} onClose={() => setCreating(false)} onMade={setToken} /> : null}
      {token ? (
        <Secret title="API key" label="API key" value={token} onClose={() => setToken(null)} />
      ) : null}
      {revoking ? (
        <ConfirmDialog
          title={`Revoke ${revoking.name}?`}
          body={<p>Anything using it stops working at once.</p>}
          confirmLabel="Revoke"
          onConfirm={async () => {
            await action.run(() => endpoints.integrations.revokeKey(org.id, revoking.id));
            return null;
          }}
          onClose={() => setRevoking(null)}
        />
      ) : null}
    </>
  );
}
