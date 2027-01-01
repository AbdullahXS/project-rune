/** Chat notifications, a copy of deliveries to S3, and single sign-on. Secrets are write-only. */

import { useQuery } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { localChosen } from "../../api/local.ts";
import { errorMessage } from "../../api/messages.ts";
import type { components } from "../../api/schema.d.ts";
import { Button, MenuItem, TextField } from "../../ui/primitives.tsx";
import { atLeast } from "../permissions.ts";
import { endpoints, keys, unwrap, useAction, useSite } from "../query.ts";
import { Check, ConfirmDialog, FormDialog, Load, More, Notice, Select } from "../ui.tsx";

export type Kind = components["schemas"]["IntegrationOut"]["kind"];
type Item = components["schemas"]["IntegrationOut"];

export const NAMES: Record<Kind, string> = {
  slack: "Slack",
  teams: "Microsoft Teams",
  discord: "Discord",
  s3_export: "S3 export",
  oidc: "Single sign-on",
};

export const useIntegrations = (orgId: string, enabled = true) =>
  useQuery({
    queryKey: keys.of(orgId, "integrations"),
    queryFn: () => unwrap(endpoints.integrations.connections(orgId)),
    enabled,
  });

const text = (item: Item, key: string) => String(item.config[key] ?? "");
const secretLabel = (label: string, item: Item) =>
  item.configured ? `${label} (saved; type to replace)` : label;

function ChatForm({ org, item, onClose }: { org: Org; item: Item; onClose: () => void }) {
  const save = useAction(keys.of(org.id, "integrations"));
  const events = useQuery({
    queryKey: keys.of(org.id, "webhook-events"),
    queryFn: () => unwrap(endpoints.integrations.events(org.id)),
  });
  const [url, setUrl] = useState("");
  const [chosen, setChosen] = useState(item.events);
  const [enabled, setEnabled] = useState(item.configured ? item.enabled : true);
  return (
    <FormDialog
      title={NAMES[item.kind]}
      submitLabel="Save"
      onClose={onClose}
      canSubmit={(item.configured || Boolean(url.trim())) && chosen.length > 0}
      onSubmit={async () => {
        const r = await endpoints.integrations.saveChat(
          org.id,
          item.kind as "slack" | "teams" | "discord",
          { url: url.trim() || null, events: chosen, enabled },
        );
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        return null;
      }}
    >
      <TextField
        label={secretLabel("Incoming webhook address", item)}
        type="password"
        autoComplete="off"
        value={url}
        onChange={setUrl}
      />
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
      <Check label="On" checked={enabled} onChange={setEnabled} />
    </FormDialog>
  );
}

function S3Form({ org, item, onClose }: { org: Org; item: Item; onClose: () => void }) {
  const save = useAction(keys.of(org.id, "integrations"));
  const [endpoint, setEndpoint] = useState(text(item, "endpoint"));
  const [bucket, setBucket] = useState(text(item, "bucket"));
  const [region, setRegion] = useState(text(item, "region"));
  const [prefix, setPrefix] = useState(text(item, "prefix"));
  const [key, setKey] = useState(text(item, "access_key_id"));
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(item.configured ? item.enabled : true);
  return (
    <FormDialog
      title={NAMES.s3_export}
      submitLabel="Save"
      onClose={onClose}
      canSubmit={Boolean(endpoint.trim() && bucket.trim() && key.trim())}
      onSubmit={async () => {
        const r = await endpoints.integrations.saveS3(org.id, {
          endpoint: endpoint.trim(),
          bucket: bucket.trim(),
          ...(region.trim() && { region: region.trim() }),
          prefix: prefix.trim(),
          access_key_id: key.trim(),
          secret_access_key: secret || null,
          enabled,
        });
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        return null;
      }}
    >
      <TextField label="Endpoint" type="url" value={endpoint} onChange={setEndpoint} />
      <TextField label="Bucket" value={bucket} onChange={setBucket} />
      <TextField label="Region" value={region} onChange={setRegion} />
      <TextField label="Folder prefix" value={prefix} onChange={setPrefix} />
      <TextField label="Access key ID" value={key} onChange={setKey} autoComplete="off" />
      <TextField
        label={secretLabel("Secret access key", item)}
        type="password"
        autoComplete="off"
        value={secret}
        onChange={setSecret}
      />
      <Check label="On" checked={enabled} onChange={setEnabled} />
    </FormDialog>
  );
}

function SsoForm({ org, item, onClose }: { org: Org; item: Item; onClose: () => void }) {
  const save = useAction(keys.of(org.id, "integrations"));
  const [issuer, setIssuer] = useState(text(item, "issuer"));
  const [clientId, setClientId] = useState(text(item, "client_id"));
  const [secret, setSecret] = useState("");
  const [domains, setDomains] = useState(((item.config.domains as string[]) ?? []).join(", "));
  const [role, setRole] = useState(text(item, "default_role"));
  const [enabled, setEnabled] = useState(item.configured ? item.enabled : true);
  const list = domains
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean);
  return (
    <FormDialog
      title={NAMES.oidc}
      submitLabel="Save"
      onClose={onClose}
      canSubmit={Boolean(issuer.trim() && clientId.trim() && list.length)}
      onSubmit={async () => {
        const r = await endpoints.integrations.saveSso(org.id, {
          issuer: issuer.trim(),
          client_id: clientId.trim(),
          client_secret: secret || null,
          domains: list,
          default_role: (role || null) as "viewer" | "creator" | null,
          enabled,
        });
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        return null;
      }}
    >
      <TextField label="Issuer address" type="url" value={issuer} onChange={setIssuer} />
      <TextField label="Client ID" value={clientId} onChange={setClientId} autoComplete="off" />
      <TextField
        label={secretLabel("Client secret", item)}
        type="password"
        autoComplete="off"
        value={secret}
        onChange={setSecret}
      />
      <TextField label="Email domains, separated by commas" value={domains} onChange={setDomains} />
      <Select
        label="People without an invitation"
        value={role}
        onChange={setRole}
        options={[
          { value: "", label: "Can't join" },
          { value: "viewer", label: "Join as viewer" },
          { value: "creator", label: "Join as creator" },
        ]}
      />
      <Check label="On" checked={enabled} onChange={setEnabled} />
    </FormDialog>
  );
}

const FORMS = {
  slack: ChatForm,
  teams: ChatForm,
  discord: ChatForm,
  s3_export: S3Form,
  oidc: SsoForm,
};

const signInLink = (site: string, orgId: string) =>
  new URL(`/login?org=${encodeURIComponent(orgId)}`, site).href;

export default function Connections({ org }: { org: Org }) {
  const query = useIntegrations(org.id);
  const action = useAction(keys.of(org.id, "integrations"));
  const [editing, setEditing] = useState<Item | null>(null);
  const [removing, setRemoving] = useState<Item | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const owner = atLeast(org.role, "owner");
  const site = useSite();

  const test = async (item: Item) => {
    setNote(null);
    const r = await action.run(() => endpoints.integrations.testConnection(org.id, item.kind));
    if (r)
      setNote({
        ok: r.data.ok,
        text: r.data.ok ? `${NAMES[item.kind]} works.` : r.data.error,
      });
  };

  const linkAccount = async () => {
    const r = await action.run(() => endpoints.sso.link(org.id));
    if (r) window.location.assign(r.data.url);
  };

  return (
    <>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      {note ? <Notice tone={note.ok ? "info" : "error"}>{note.text}</Notice> : null}
      <Load query={query}>
        {(items) => (
          <ul className="bz-grants" aria-label="Connections">
            {items
              // Nobody signs in to the workspace on this computer from elsewhere.
              .filter((i) => i.kind !== "oidc" || (owner && !localChosen()))
              .map((i) => (
                <li key={i.kind}>
                  <span>
                    {NAMES[i.kind]}
                    {i.configured ? <small>{i.enabled ? "On" : "Off"}</small> : null}
                    {i.last_error ? <small className="field-error">{i.last_error}</small> : null}
                  </span>
                  <span className="bz-row bz-end">
                    <Button
                      aria-label={`${i.configured ? "Edit" : "Set up"} ${NAMES[i.kind]}`}
                      onPress={() => setEditing(i)}
                    >
                      {i.configured ? "Edit" : "Set up"}
                    </Button>
                    {i.configured ? (
                      <More label={`More for ${NAMES[i.kind]}`}>
                        <MenuItem id="test" onAction={() => void test(i)}>
                          Test
                        </MenuItem>
                        {i.kind === "oidc" ? (
                          <>
                            <MenuItem
                              id="copy"
                              onAction={() =>
                                void navigator.clipboard.writeText(signInLink(site, org.id)).then(
                                  () => setNote({ ok: true, text: "Sign-in link copied." }),
                                  () => setNote({ ok: false, text: signInLink(site, org.id) }),
                                )
                              }
                            >
                              Copy sign-in link
                            </MenuItem>
                            {/* Linking is tied to the browser that starts it. */}
                            {isTauri() ? null : (
                              <MenuItem id="link" onAction={() => void linkAccount()}>
                                Link my account
                              </MenuItem>
                            )}
                          </>
                        ) : null}
                        <MenuItem id="remove" onAction={() => setRemoving(i)}>
                          Remove
                        </MenuItem>
                      </More>
                    ) : null}
                  </span>
                </li>
              ))}
          </ul>
        )}
      </Load>
      {editing
        ? (() => {
            const Form = FORMS[editing.kind];
            return <Form org={org} item={editing} onClose={() => setEditing(null)} />;
          })()
        : null}
      {removing ? (
        <ConfirmDialog
          title={`Remove ${NAMES[removing.kind]}?`}
          body={<p>Its settings and saved secret are deleted.</p>}
          confirmLabel="Remove"
          onConfirm={async () => {
            await action.run(() => endpoints.integrations.removeConnection(org.id, removing.kind));
            return null;
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </>
  );
}
