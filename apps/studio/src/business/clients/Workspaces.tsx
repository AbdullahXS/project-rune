import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Level, Org, Workspace } from "../../api/endpoints.ts";
import { localChosen } from "../../api/local.ts";
import { errorMessage } from "../../api/messages.ts";
import { Button, Dialog, Menu, MenuItem, TextField } from "../../ui/primitives.tsx";
import { atLeast, LEVEL_LABEL, ROLE_LABEL } from "../permissions.ts";
import { endpoints, keys, unwrap, useAction, useMembers, useWorkspaces } from "../query.ts";
import { Check, Empty, FormDialog, Load, Notice, Section, Select } from "../ui.tsx";

const LEVELS = Object.entries(LEVEL_LABEL).map(([value, label]) => ({ value, label }));

function WorkspaceDialog({
  org,
  clientId,
  workspace,
  onClose,
}: {
  org: Org;
  clientId: string | null;
  workspace: Workspace | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(workspace?.name ?? "");
  const [restricted, setRestricted] = useState(workspace?.restricted ?? false);
  const save = useAction(keys.of(org.id, "workspaces"), keys.of(org.id, "activity"));
  return (
    <FormDialog
      title={workspace ? "Edit workspace" : "New workspace"}
      submitLabel={workspace ? "Save" : "Create workspace"}
      onClose={onClose}
      canSubmit={Boolean(name.trim())}
      onSubmit={async () => {
        const r = workspace
          ? await endpoints.workspaces.update(org.id, workspace.id, {
              name: name.trim(),
              restricted,
            })
          : await endpoints.workspaces.create(org.id, {
              name: name.trim(),
              client_id: clientId,
              restricted,
            });
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        return null;
      }}
    >
      <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={200} />
      {localChosen() ? null : (
        <Check label="Restricted" checked={restricted} onChange={setRestricted} />
      )}
    </FormDialog>
  );
}

/** The way on from an empty screen when the organisation has no workspace to put anything in. */
export function FirstWorkspace({ org }: { org: Org }) {
  const workspaces = useWorkspaces(org.id);
  const [creating, setCreating] = useState(false);
  if (workspaces.data?.length !== 0 || !atLeast(org.role, "manager")) return null;
  return (
    <>
      <Button onPress={() => setCreating(true)}>New workspace</Button>
      {creating ? (
        <WorkspaceDialog
          org={org}
          clientId={null}
          workspace={null}
          onClose={() => setCreating(false)}
        />
      ) : null}
    </>
  );
}

function AccessDialog({
  org,
  workspace,
  onClose,
}: {
  org: Org;
  workspace: Workspace;
  onClose: () => void;
}) {
  const key = keys.of(org.id, "grants", workspace.id);
  const grants = useQuery({
    queryKey: key,
    queryFn: () => unwrap(endpoints.workspaces.grants(org.id, workspace.id)),
  });
  const members = useMembers(org.id);
  const change = useAction(key);
  const [person, setPerson] = useState("");
  const [level, setLevel] = useState<Level>("view");

  const byId = new Map(members.data?.map((m) => [m.user_id, m]));
  const granted = new Set(grants.data?.map((g) => g.user_id));
  // Managers and above already have full access; a grant would change nothing.
  const candidates = (members.data ?? []).filter(
    (m) => m.status === "active" && !granted.has(m.user_id) && !atLeast(m.role, "manager"),
  );

  return (
    <Dialog title={`Access to ${workspace.name}`} isOpen onOpenChange={(o) => !o && onClose()}>
      <p className="hint">
        {workspace.restricted
          ? "Restricted: only these people, and managers and above, can open it."
          : "Creators and viewers can already open it. Guests only see it if listed here."}
      </p>
      {change.error ? <Notice tone="error">{change.error}</Notice> : null}
      <Load query={grants}>
        {(list) =>
          list.length === 0 ? (
            <p className="hint">No one added</p>
          ) : (
            <ul className="bz-grants">
              {list.map((g) => {
                const m = byId.get(g.user_id);
                const name = m?.display_name || m?.email || "Former member";
                return (
                  <li key={g.user_id}>
                    <span>
                      <span className="bz-primary">{name}</span>
                      {m ? <small>{ROLE_LABEL[m.role]}</small> : null}
                    </span>
                    <Select
                      hideLabel
                      label={`Access level of ${name}`}
                      value={g.level}
                      options={LEVELS}
                      isDisabled={change.busy}
                      onChange={(v) =>
                        void change.run(() =>
                          endpoints.workspaces.setGrant(
                            org.id,
                            workspace.id,
                            g.user_id,
                            v as Level,
                          ),
                        )
                      }
                    />
                    <Button
                      variant="ghost"
                      aria-label={`Remove ${name}`}
                      onPress={() =>
                        void change.run(() =>
                          endpoints.workspaces.removeGrant(org.id, workspace.id, g.user_id),
                        )
                      }
                    >
                      Remove
                    </Button>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Load>
      {candidates.length > 0 ? (
        <div className="bz-inline">
          <Select
            label="Add a person"
            value={person}
            onChange={setPerson}
            options={[
              { value: "", label: "Choose…" },
              ...candidates.map((m) => ({
                value: m.user_id,
                label: `${m.display_name || m.email} (${ROLE_LABEL[m.role].toLowerCase()})`,
              })),
            ]}
          />
          <Select
            label="Level"
            value={level}
            onChange={(v) => setLevel(v as Level)}
            options={LEVELS}
          />
          <Button
            isDisabled={!person || change.busy}
            onPress={async () => {
              if (
                await change.run(() =>
                  endpoints.workspaces.setGrant(org.id, workspace.id, person, level),
                )
              )
                setPerson("");
            }}
          >
            Add
          </Button>
        </div>
      ) : null}
      <div className="dialog-actions">
        <Button variant="primary" onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

/** The workspaces of one client, or the internal ones when `clientId` is null. */
export function Workspaces({
  org,
  clientId,
  title = "Workspaces",
}: {
  org: Org;
  clientId: string | null;
  title?: string;
}) {
  const manager = atLeast(org.role, "manager");
  const query = useWorkspaces(org.id);
  const change = useAction(keys.of(org.id, "workspaces"));
  const [editing, setEditing] = useState<Workspace | null | undefined>(undefined);
  const [access, setAccess] = useState<Workspace | null>(null);

  return (
    <Section
      title={title}
      actions={manager ? <Button onPress={() => setEditing(null)}>New workspace</Button> : null}
    >
      {change.error ? <Notice tone="error">{change.error}</Notice> : null}
      <Load query={query}>
        {(all) => {
          const list = all.filter((w) => w.client_id === clientId);
          if (list.length === 0) return <Empty title="No workspaces" />;
          return (
            <table className="bz-table">
              <thead>
                <tr>
                  <th scope="col">Workspace</th>
                  <th scope="col">Your access</th>
                  <th scope="col">
                    <span className="bz-sr">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((w) => (
                  <tr key={w.id} data-muted={w.archived_at ? true : undefined}>
                    <td>
                      <span className="bz-primary">{w.name}</span>
                      <small>
                        {[
                          w.restricted ? "Restricted" : "Open to members",
                          w.archived_at && "Archived",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </td>
                    <td>{LEVEL_LABEL[w.level]}</td>
                    <td className="bz-cell-actions">
                      {manager ? (
                        <>
                          {localChosen() ? null : (
                            <Button
                              variant="ghost"
                              aria-label={`Manage access to ${w.name}`}
                              isDisabled={Boolean(w.archived_at)}
                              onPress={() => setAccess(w)}
                            >
                              Access
                            </Button>
                          )}
                          <Menu
                            trigger={
                              <Button variant="ghost" aria-label={`More for ${w.name}`}>
                                ⋯
                              </Button>
                            }
                          >
                            <MenuItem id="edit" onAction={() => setEditing(w)}>
                              {localChosen() ? "Rename" : "Rename or restrict"}
                            </MenuItem>
                            <MenuItem
                              id="archive"
                              onAction={() =>
                                void change.run(() =>
                                  endpoints.workspaces.update(org.id, w.id, {
                                    archived: !w.archived_at,
                                  }),
                                )
                              }
                            >
                              {w.archived_at ? "Restore" : "Archive"}
                            </MenuItem>
                          </Menu>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        }}
      </Load>
      {editing !== undefined ? (
        <WorkspaceDialog
          org={org}
          clientId={clientId}
          workspace={editing}
          onClose={() => setEditing(undefined)}
        />
      ) : null}
      {access ? (
        <AccessDialog org={org} workspace={access} onClose={() => setAccess(null)} />
      ) : null}
    </Section>
  );
}
