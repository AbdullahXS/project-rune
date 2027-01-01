import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api/client.ts";
import type { Org } from "../../api/endpoints.ts";
import { localChosen } from "../../api/local.ts";
import { copyPlace } from "../../api/server.ts";
import { navigate } from "../../app/router.ts";
import { KIND_LABEL, timeAgo } from "../../features/projects/format.ts";
import { ConflictDialog } from "../../features/sync/ConflictDialog.tsx";
import { SyncBadge } from "../../features/sync/SyncBadge.tsx";
import { getSyncEngine } from "../../sync/instance.ts";
import { mergeProjects, type ProjectRow } from "../../sync/status.ts";
import { Button, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { FirstWorkspace } from "../clients/Workspaces.tsx";
import { keptFor } from "../deleted/kept.ts";
import type { SectionProps } from "../nav.ts";
import { atLeast, editableWorkspaces } from "../permissions.ts";
import { unwrap, useAction, useCapabilities, useOrgProjects, useWorkspaces } from "../query.ts";
import { go, href } from "../route.ts";
import { ConfirmDialog, Empty, Load, More, Notice, Page, Select, Tools } from "../ui.tsx";
import { type Movable, MoveDialog, NewOrgProject, useWorkspaceOptions } from "./dialogs.tsx";
import { ProjectLinks } from "./Links.tsx";
import { prepareProject } from "./open.ts";
import { ProjectTable } from "./ProjectTable.tsx";
import { useLocalProjects } from "./useProjects.ts";

const movable = (row: ProjectRow): Movable => ({
  name: row.name,
  ...(row.local && { localId: row.local.id }),
  ...((row.local?.cloud?.remoteId ?? row.remote?.id) && {
    remoteId: row.local?.cloud?.remoteId ?? row.remote?.id,
  }),
});

/** Projects that belong to no organisation: in this browser, in your cloud, or both. */
function usePersonalRows() {
  const local = useLocalProjects();
  const remote = useQuery({
    queryKey: ["personal"],
    queryFn: () => unwrap(api.projects.list()),
  });
  const mine = new Set(remote.data?.map((p) => p.id));
  // A linked project that is not in the personal list belongs to an organisation.
  const rows = mergeProjects(
    local.projects.filter((p) => !p.cloud || mine.has(p.cloud.remoteId)),
    remote.data ?? null,
  );
  return { rows, remote, local };
}

function Personal({ org, canMove }: { org: Org; canMove: boolean }) {
  const { rows, remote, local } = usePersonalRows();
  const changed = useAction(["personal"]);
  const capabilities = useCapabilities();
  const [moving, setMoving] = useState<ProjectRow | null>(null);
  const [deleting, setDeleting] = useState<ProjectRow | null>(null);
  const [conflict, setConflict] = useState<ProjectRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const open = async (row: ProjectRow) => {
    if (row.local) return navigate({ name: "editor", id: row.local.id });
    if (!row.remote) return;
    setBusy(row.key);
    const r = await prepareProject(row.remote.id, true);
    setBusy(null);
    if (r.ok) r.open();
    else setNotice(r.message);
  };

  return (
    <>
      {notice ? <Notice tone="error">{notice}</Notice> : null}
      {remote.error ? (
        <Notice tone="error">Your projects couldn't be loaded. {remote.error.message}</Notice>
      ) : null}
      {rows.length === 0 ? (
        <Empty title="No personal projects" />
      ) : (
        <table className="bz-table">
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col" className="bz-wide">
                Changed
              </th>
              <th scope="col">
                <span className="bz-sr">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const cloudId = row.local?.cloud?.remoteId ?? row.remote?.id;
              return (
                <tr key={row.key}>
                  <td>
                    <span className="bz-primary">{row.name}</span>
                    <small>
                      {KIND_LABEL[row.kind as keyof typeof KIND_LABEL] ?? row.kind} ·{" "}
                      <SyncBadge badge={row.badge} />
                    </small>
                  </td>
                  <td className="bz-wide">{timeAgo(row.updatedAt)}</td>
                  <td className="bz-cell-actions">
                    {row.badge === "conflict" ? (
                      <Button onPress={() => setConflict(row)}>Resolve</Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      aria-label={`Open ${row.name}`}
                      isDisabled={busy !== null}
                      onPress={() => void open(row)}
                    >
                      {busy === row.key ? "Opening…" : "Open"}
                    </Button>
                    {canMove || cloudId ? (
                      <Menu
                        trigger={
                          <Button variant="ghost" aria-label={`More for ${row.name}`}>
                            ⋯
                          </Button>
                        }
                      >
                        {canMove ? (
                          <MenuItem id="move" onAction={() => setMoving(row)}>
                            Move into a workspace
                          </MenuItem>
                        ) : null}
                        {cloudId ? (
                          <MenuItem id="delete" onAction={() => setDeleting(row)}>
                            Delete the {copyPlace()} copy
                          </MenuItem>
                        ) : null}
                      </Menu>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {moving ? (
        <MoveDialog org={org} projects={[movable(moving)]} onClose={() => setMoving(null)} />
      ) : null}
      {deleting ? (
        <ConfirmDialog
          title={`Delete the ${copyPlace()} copy of ${deleting.name}?`}
          body={
            <p>
              {deleting.local
                ? localChosen()
                  ? "The project on your start page stays."
                  : "The copy in this browser stays. Your other devices can no longer get it from the cloud."
                : "There is no copy in this browser."}{" "}
              {keptFor(capabilities.data?.deleted_keep_days)}
            </p>
          }
          confirmLabel={`Delete ${copyPlace()} copy`}
          onConfirm={async () => {
            const id = deleting.local?.cloud?.remoteId ?? deleting.remote?.id;
            const r = await getSyncEngine().deleteCloudCopy(id as string);
            if (!r.ok) return r.message;
            await changed.run(async () => ({ ok: true, data: null }));
            return null;
          }}
          onClose={() => setDeleting(null)}
        />
      ) : null}
      <p className="hint">
        <a href={href("account", "deleted")}>Recently deleted</a>
      </p>
      <ConflictDialog
        projectId={conflict?.local?.id ?? ""}
        projectName={conflict?.name ?? ""}
        isOpen={conflict !== null}
        onClose={() => setConflict(null)}
        onResolved={() => void local.refresh()}
      />
    </>
  );
}

function AddExisting({ org, onClose }: { org: Org; onClose: () => void }) {
  const { rows, remote } = usePersonalRows();
  if (remote.isPending) return null;
  const list = rows.filter((r) => r.badge !== "conflict").map(movable);
  return <MoveDialog org={org} projects={list} onClose={onClose} />;
}

export default function Projects({ org, id }: SectionProps) {
  const [tab, setTab] = useState<"org" | "personal">("org");
  const [query, setQuery] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [dialog, setDialog] = useState<"new" | "add" | null>(null);
  const projects = useOrgProjects(org.id);
  const workspaces = useWorkspaces(org.id);
  const options = useWorkspaceOptions(org, (w) => w);
  const canCreate = editableWorkspaces(workspaces.data ?? []).length > 0;

  return (
    <Page
      title="Projects"
      actions={
        canCreate ? (
          <>
            <Button variant="primary" onPress={() => setDialog("new")}>
              New project
            </Button>
            <More label="More">
              <MenuItem id="add" onAction={() => setDialog("add")}>
                Add from this device
              </MenuItem>
            </More>
          </>
        ) : null
      }
    >
      <Tools>
        <Segmented
          label="Which projects"
          value={tab}
          onChange={setTab}
          options={[
            { id: "org", label: "Workspaces" },
            { id: "personal", label: "Personal" },
          ]}
        />
        {tab === "org" ? (
          <>
            <input
              type="search"
              className="input"
              aria-label="Search projects"
              placeholder="Search projects"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select
              hideLabel
              label="Workspace"
              value={workspaceId}
              onChange={setWorkspaceId}
              options={[{ value: "", label: "All workspaces" }, ...options]}
            />
          </>
        ) : null}
      </Tools>

      {tab === "personal" ? (
        <Personal org={org} canMove={canCreate} />
      ) : (
        <Load query={projects}>
          {(all) => {
            if (all.length === 0)
              return (
                <Empty
                  title={localChosen() ? "No projects yet" : "No shared projects yet"}
                  action={<FirstWorkspace org={org} />}
                />
              );
            const needle = query.trim().toLocaleLowerCase();
            const shown = all.filter(
              (p) =>
                (!workspaceId || p.workspace_id === workspaceId) &&
                p.name.toLocaleLowerCase().includes(needle),
            );
            return shown.length ? (
              <ProjectTable org={org} projects={shown} />
            ) : (
              <p className="hint">No project matches.</p>
            );
          }}
        </Load>
      )}
      {dialog === "new" ? <NewOrgProject org={org} onClose={() => setDialog(null)} /> : null}
      {dialog === "add" ? <AddExisting org={org} onClose={() => setDialog(null)} /> : null}
      {id ? <ProjectLinks org={org} projectId={id} onClose={() => go(org.id, "projects")} /> : null}
    </Page>
  );
}
