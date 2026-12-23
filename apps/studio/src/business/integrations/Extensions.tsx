import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { components } from "../../api/schema.d.ts";
import { Button, MenuItem, TextField } from "../../ui/primitives.tsx";
import { atLeast } from "../permissions.ts";
import { endpoints, keys, unwrap, useAction } from "../query.ts";
import {
  Check,
  ConfirmDialog,
  Empty,
  FormDialog,
  Load,
  More,
  Notice,
  Section,
  Select,
} from "../ui.tsx";
import { ExtensionFrame } from "./Frame.tsx";

type Installed = components["schemas"]["ExtensionOut"];

/** Nothing is installed or widened until these exact permissions are accepted. */
function Consent({
  title,
  permissions,
  submitLabel,
  onAccept,
  onClose,
}: {
  title: string;
  permissions: string[];
  submitLabel: string;
  onAccept: (accepted: string[]) => Promise<string | null | undefined>;
  onClose: () => void;
}) {
  return (
    <FormDialog
      title={title}
      submitLabel={submitLabel}
      onClose={onClose}
      onSubmit={() => onAccept(permissions)}
    >
      {permissions.length ? (
        <>
          <p>It will be able to:</p>
          <ul className="bz-plain" aria-label="Permissions">
            {permissions.map((s) => (
              <li key={s}>{describe(s)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>It asks for no access to your data.</p>
      )}
    </FormDialog>
  );
}

function describe(scope: string) {
  if (scope === "workspaces:read") return "See workspace names and their clients";
  const [area, verb] = scope.split(":");
  return `${verb === "write" ? "Change" : "Read"} ${area}`;
}

function Settings({ org, item, onClose }: { org: Org; item: Installed; onClose: () => void }) {
  const fields = item.manifest?.configuration ?? [];
  const save = useAction(keys.of(org.id, "extensions"));
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(
      fields.map((f) => {
        const value = item.config[f.key] ?? f.default;
        return [f.key, f.type === "boolean" ? Boolean(value) : String(value ?? "")];
      }),
    ),
  );
  const set = (key: string) => (value: string | boolean) =>
    setValues((v) => ({ ...v, [key]: value }));
  return (
    <FormDialog
      title={`${item.manifest?.name ?? item.extension_id} settings`}
      submitLabel="Save"
      onClose={onClose}
      onSubmit={async () => {
        const config = Object.fromEntries(
          fields
            // An untouched secret stays as it is.
            .filter((f) => !(f.type === "secret" && !values[f.key]))
            .map((f) => [
              f.key,
              f.type === "number"
                ? values[f.key] === ""
                  ? null
                  : Number(values[f.key])
                : (values[f.key] as string | boolean),
            ]),
        );
        const r = await endpoints.integrations.configure(org.id, item.extension_id, config);
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        return null;
      }}
    >
      {fields.map((f) =>
        f.type === "boolean" ? (
          <Check
            key={f.key}
            label={f.label}
            checked={Boolean(values[f.key])}
            onChange={set(f.key)}
          />
        ) : f.type === "select" ? (
          <Select
            key={f.key}
            label={f.label}
            value={String(values[f.key])}
            onChange={set(f.key)}
            options={(f.options ?? []).map((o) => ({ value: o, label: o }))}
          />
        ) : (
          <TextField
            key={f.key}
            label={item.secrets_set.includes(f.key) ? `${f.label} (set; type to replace)` : f.label}
            type={f.type === "secret" ? "password" : "text"}
            value={String(values[f.key])}
            onChange={set(f.key)}
            autoComplete="off"
          />
        ),
      )}
    </FormDialog>
  );
}

export default function Extensions({ org }: { org: Org }) {
  const admin = atLeast(org.role, "admin");
  const installed = useQuery({
    queryKey: keys.of(org.id, "extensions"),
    queryFn: () => unwrap(endpoints.integrations.installed(org.id)),
  });
  const catalogue = useQuery({
    queryKey: keys.of(org.id, "extensions", "catalogue"),
    queryFn: () => unwrap(endpoints.integrations.catalogue(org.id)),
  });
  const action = useAction(keys.of(org.id, "extensions"));
  const [asking, setAsking] = useState<{
    id: string;
    name: string;
    permissions: string[];
    update: boolean;
  } | null>(null);
  const [configuring, setConfiguring] = useState<Installed | null>(null);
  const [removing, setRemoving] = useState<Installed | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  const offered = catalogue.data?.filter((e) => !e.installed_version) ?? [];
  const nameOf = (item: Installed) => item.manifest?.name ?? item.extension_id;
  const manifestOf = (id: string) =>
    catalogue.data?.find((e) => e.manifest.identifier === id)?.manifest;

  return (
    <>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={installed}>
        {(list) => {
          const items = list;
          const open = items.find((i) => i.extension_id === running && i.enabled);
          return (
            <>
              {items.length === 0 ? (
                offered.length === 0 && catalogue.data ? (
                  <Empty title="No extensions available" />
                ) : null
              ) : (
                <ul className="bz-grants" aria-label="Installed extensions">
                  {items.map((i) => (
                    <li key={i.extension_id}>
                      <span>
                        {nameOf(i)}
                        <small>
                          {i.version}
                          {i.enabled ? "" : " · off"}
                          {i.available ? "" : " · no longer available"}
                        </small>
                      </span>
                      {i.enabled && i.available ? (
                        <Button
                          aria-label={`${running === i.extension_id ? "Close" : "Open"} ${nameOf(i)}`}
                          onPress={() =>
                            setRunning(running === i.extension_id ? null : i.extension_id)
                          }
                        >
                          {running === i.extension_id ? "Close" : "Open"}
                        </Button>
                      ) : null}
                      {admin && i.update ? (
                        <Button
                          aria-label={`Update ${nameOf(i)}`}
                          onPress={() =>
                            setAsking({
                              id: i.extension_id,
                              name: nameOf(i),
                              permissions: manifestOf(i.extension_id)?.permissions ?? i.permissions,
                              update: true,
                            })
                          }
                        >
                          Update
                        </Button>
                      ) : null}
                      {admin ? (
                        <More label={`More for ${nameOf(i)}`}>
                          <MenuItem
                            id="power"
                            onAction={() =>
                              void action.run(() =>
                                endpoints.integrations.setEnabled(
                                  org.id,
                                  i.extension_id,
                                  !i.enabled,
                                ),
                              )
                            }
                          >
                            {i.enabled ? "Turn off" : "Turn on"}
                          </MenuItem>
                          {i.manifest?.configuration?.length ? (
                            <MenuItem id="settings" onAction={() => setConfiguring(i)}>
                              Settings
                            </MenuItem>
                          ) : null}
                          <MenuItem id="remove" onAction={() => setRemoving(i)}>
                            Remove
                          </MenuItem>
                        </More>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {open ? (
                <ExtensionFrame
                  key={`${open.extension_id}@${open.version}`}
                  org={org}
                  id={open.extension_id}
                  name={nameOf(open)}
                />
              ) : null}
            </>
          );
        }}
      </Load>
      {offered.length ? (
        <Section title="Available">
          <ul className="bz-grants" aria-label="Available extensions">
            {offered.map((e) => (
              <li key={e.manifest.identifier}>
                <span>
                  {e.manifest.name}
                  <small>
                    {e.manifest.publisher} · {e.manifest.version} · {e.manifest.description}
                  </small>
                </span>
                {admin ? (
                  <Button
                    isDisabled={!e.compatible}
                    aria-label={`Install ${e.manifest.name}`}
                    onPress={() =>
                      setAsking({
                        id: e.manifest.identifier,
                        name: e.manifest.name,
                        permissions: e.manifest.permissions ?? [],
                        update: false,
                      })
                    }
                  >
                    {e.compatible ? "Install" : "Incompatible"}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {asking ? (
        <Consent
          title={`${asking.update ? "Update" : "Install"} ${asking.name}`}
          submitLabel={asking.update ? "Accept and update" : "Accept and install"}
          permissions={asking.permissions}
          onClose={() => setAsking(null)}
          onAccept={async (accepted) => {
            const r = asking.update
              ? await endpoints.integrations.update(org.id, asking.id, accepted)
              : await endpoints.integrations.install(org.id, asking.id, accepted);
            if (!r.ok) {
              // The server knows what is really being asked; show that and ask again.
              const wanted = (r.error.details as { permissions?: string[] } | undefined)
                ?.permissions;
              if (r.error.code === "consent_required" && wanted)
                setAsking({ ...asking, permissions: wanted });
              return errorMessage(r.error);
            }
            await action.run(async () => r);
            return null;
          }}
        />
      ) : null}
      {configuring ? (
        <Settings org={org} item={configuring} onClose={() => setConfiguring(null)} />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Remove ${nameOf(removing)}?`}
          body={<p>Its settings and stored secrets are deleted.</p>}
          confirmLabel="Remove"
          onConfirm={async () => {
            await action.run(() => endpoints.integrations.uninstall(org.id, removing.extension_id));
            return null;
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </>
  );
}
