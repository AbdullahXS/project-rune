import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { RemoteProjectSummary } from "../../api/client.ts";
import type { Org } from "../../api/endpoints.ts";
import { KIND_LABEL, timeAgo } from "../../features/projects/format.ts";
import { ConflictDialog } from "../../features/sync/ConflictDialog.tsx";
import { SyncBadge } from "../../features/sync/SyncBadge.tsx";
import { getSyncEngine } from "../../sync/instance.ts";
import { badgeFor } from "../../sync/status.ts";
import { Button, Dialog, MenuItem } from "../../ui/primitives.tsx";
import { keptFor, reviewLinksStop } from "../deleted/kept.ts";
import { keys, production, unwrap, useAction, useCapabilities, useWorkspaces } from "../query.ts";
import { ConfirmDialog, More, Notice } from "../ui.tsx";
import { ProjectLinks } from "./Links.tsx";
import { prepareProject } from "./open.ts";
import { useLocalProjects } from "./useProjects.ts";

export function ProjectTable({ org, projects }: { org: Org; projects: RemoteProjectSummary[] }) {
  const workspaces = useWorkspaces(org.id);
  const local = useLocalProjects();
  const refresh = useAction(
    keys.of(org.id, "projects"),
    keys.of(org.id, "activity"),
    keys.of(org.id, "deleted"),
  );
  const capabilities = useCapabilities();
  const [opening, setOpening] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const [viewing, setViewing] = useState<RemoteProjectSummary | null>(null);
  const [missing, setMissing] = useState<{ count: number; open: () => void } | null>(null);
  const [deleting, setDeleting] = useState<RemoteProjectSummary | null>(null);
  const links = useQuery({
    queryKey: keys.of(org.id, "review-links", deleting?.id),
    queryFn: () => unwrap(production.takeouts.reviewLinks(deleting?.id as string)),
    enabled: deleting !== null,
    staleTime: 0,
  });
  const [conflict, setConflict] = useState<{ id: string; name: string } | null>(null);

  const workspace = (p: RemoteProjectSummary) =>
    workspaces.data?.find((w) => w.id === p.workspace_id);
  const clientName = (p: RemoteProjectSummary) => workspace(p)?.client?.name;

  const open = async (p: RemoteProjectSummary, edit: boolean) => {
    setNotice(null);
    setOpening(p.id);
    const r = await prepareProject(p.id, edit);
    setOpening(null);
    if (!r.ok) return setNotice(r.message);
    if (r.missing > 0) setMissing({ count: r.missing, open: r.open });
    else r.open();
  };

  return (
    <>
      {notice ? <Notice tone="error">{notice}</Notice> : null}
      <table className="bz-table">
        <thead>
          <tr>
            <th scope="col">Project</th>
            <th scope="col" className="bz-wide">
              Workspace
            </th>
            <th scope="col" className="bz-wide">
              Changed
            </th>
            <th scope="col">
              <span className="bz-sr">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {projects.map((p) => {
            const w = workspace(p);
            const edit = w?.level === "edit" && !w.archived_at;
            const here = local.projects.find((l) => l.cloud?.remoteId === p.id);
            const badge = here ? badgeFor(here) : null;
            const client = clientName(p);
            return (
              <tr key={p.id}>
                <td>
                  <span className="bz-primary">{p.name}</span>
                  <small>
                    {KIND_LABEL[p.kind as keyof typeof KIND_LABEL] ?? p.kind}
                    {badge && badge !== "synced" ? (
                      <>
                        {" · "}
                        <SyncBadge badge={badge} />
                      </>
                    ) : null}
                  </small>
                </td>
                <td className="bz-wide">
                  {w?.name}
                  {client ? <small>{client}</small> : null}
                </td>
                <td className="bz-wide">
                  {timeAgo(p.updated_at)}
                  {p.changed_by_name ? <small>{p.changed_by_name}</small> : null}
                </td>
                <td className="bz-cell-actions">
                  {here && badge === "conflict" ? (
                    <Button onPress={() => setConflict({ id: here.id, name: here.name })}>
                      Resolve
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    aria-label={`${edit ? "Open" : "View"} ${p.name}`}
                    isDisabled={opening !== null}
                    onPress={() => (edit ? void open(p, true) : setViewing(p))}
                  >
                    {opening === p.id ? "Opening…" : edit ? "Open" : "View"}
                  </Button>
                  <More label={`More for ${p.name}`}>
                    <MenuItem id="links" onAction={() => setLinked(p.id)}>
                      Connected work
                    </MenuItem>
                    {edit ? (
                      <MenuItem id="delete" onAction={() => setDeleting(p)}>
                        Delete
                      </MenuItem>
                    ) : null}
                  </More>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {linked ? (
        <ProjectLinks org={org} projectId={linked} onClose={() => setLinked(null)} />
      ) : null}
      {viewing ? (
        <Dialog title="View only" isOpen onOpenChange={(o) => !o && setViewing(null)}>
          <p>
            You can see "{viewing.name}" but not change it. It opens as a separate copy on this
            device. Edits you make to the copy are not saved to {org.name}.
          </p>
          <div className="dialog-actions">
            <Button onPress={() => setViewing(null)}>Cancel</Button>
            <Button
              variant="primary"
              onPress={() => {
                const p = viewing;
                setViewing(null);
                void open(p, false);
              }}
            >
              Open a copy
            </Button>
          </div>
        </Dialog>
      ) : null}
      {missing ? (
        <Dialog title="Some files are missing" isOpen onOpenChange={(o) => !o && setMissing(null)}>
          <p>
            {missing.count} {missing.count === 1 ? "image or font is" : "images or fonts are"} not
            on the server. The project opens without {missing.count === 1 ? "it" : "them"}.
          </p>
          <div className="dialog-actions">
            <Button onPress={() => setMissing(null)}>Cancel</Button>
            <Button variant="primary" onPress={missing.open}>
              Open anyway
            </Button>
          </div>
        </Dialog>
      ) : null}
      {deleting ? (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          body={
            <p>
              It is removed from {org.name} for everyone. A copy already on someone's device stays
              there as a local project. {reviewLinksStop(links.data?.working)}
              {keptFor(capabilities.data?.deleted_keep_days)}
            </p>
          }
          confirmLabel="Delete project"
          onConfirm={async () => {
            const r = await getSyncEngine().deleteCloudCopy(deleting.id);
            if (!r.ok) return r.message;
            await refresh.run(async () => ({ ok: true, data: null }));
            return null;
          }}
          onClose={() => setDeleting(null)}
        />
      ) : null}
      <ConflictDialog
        projectId={conflict?.id ?? ""}
        projectName={conflict?.name ?? ""}
        isOpen={conflict !== null}
        onClose={() => setConflict(null)}
        onResolved={() => void local.refresh()}
      />
    </>
  );
}
