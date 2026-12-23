/** Everything connected to one project: its client, jobs, reviews and deliveries. */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Org } from "../../api/endpoints.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { atLeast } from "../permissions.ts";
import { keys, production, unwrap, useOrgProjects, useWorkspaces } from "../query.ts";
import { href } from "../route.ts";
import { Loading } from "../ui.tsx";
import { REVIEW_STATUS, STATUS_LABEL } from "../work.ts";

interface Link {
  id: string;
  to: string;
  label: string;
  note: string;
}

export function ProjectLinks({
  org,
  projectId,
  onClose,
}: {
  org: Org;
  projectId: string;
  onClose: () => void;
}) {
  const staff = atLeast(org.role, "viewer");
  const projects = useOrgProjects(org.id);
  const workspaces = useWorkspaces(org.id);
  const project = projects.data?.find((p) => p.id === projectId);
  const workspace = workspaces.data?.find((w) => w.id === project?.workspace_id);
  const reviews = useQuery({
    queryKey: keys.of(org.id, "reviews", { project_id: projectId }),
    queryFn: () => unwrap(production.reviews.list(org.id, { project_id: projectId })),
  });
  const jobs = useQuery({
    queryKey: keys.of(org.id, "jobs", "of-project", workspace?.id),
    queryFn: () =>
      unwrap(production.jobs.list(org.id, { workspace_id: workspace?.id ?? null, limit: 100 })),
    enabled: staff && Boolean(workspace),
  });
  // The list carries no items, so look inside the newest deliveries of this workspace.
  const deliveries = useQuery({
    queryKey: keys.of(org.id, "deliveries", "of-project", projectId),
    queryFn: async () => {
      const page = await unwrap(production.deliveries.list(org.id, { limit: 100 }));
      const near = page.items.filter((d) => d.workspace_id === workspace?.id).slice(0, 30);
      const full = await Promise.all(
        near.map((d) => unwrap(production.deliveries.get(org.id, d.id))),
      );
      return full.filter((d) => d.items.some((i) => i.project_id === projectId));
    },
    enabled: staff && Boolean(workspace),
  });

  const list = (title: string, empty: string, items: Link[] | undefined): ReactNode => (
    <section aria-label={title}>
      <h3 className="bz-links-title">{title}</h3>
      {!items ? (
        <Loading />
      ) : items.length === 0 ? (
        <p className="hint">{empty}</p>
      ) : (
        <ul className="bz-grants">
          {items.map((l) => (
            <li key={l.id}>
              <a href={l.to} onClick={onClose}>
                {l.label}
              </a>
              <small>{l.note}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <Dialog
      title={project ? `${project.name}: connected work` : "Connected work"}
      isOpen
      onOpenChange={(o) => !o && onClose()}
    >
      <p className="hint">
        {workspace?.client ? (
          <>
            Client:{" "}
            {staff ? (
              <a href={href(org.id, "clients", workspace.client.id)} onClick={onClose}>
                {workspace.client.name}
              </a>
            ) : (
              workspace.client.name
            )}
          </>
        ) : (
          "Internal work"
        )}
        {workspace ? ` · ${workspace.name}` : ""}
      </p>
      {staff
        ? list(
            "Jobs",
            "No job uses this project.",
            jobs.data?.items
              .filter((j) => j.project_id === projectId)
              .map((j) => ({
                id: j.id,
                to: href(org.id, "production", j.id),
                label: j.title,
                note: STATUS_LABEL[j.status],
              })),
          )
        : null}
      {list(
        "Reviews",
        "Not reviewed yet.",
        reviews.data?.items.map((r) => ({
          id: r.id,
          to: href(org.id, "reviews", r.id),
          label: r.title,
          note: `Round ${r.round} · ${REVIEW_STATUS[r.status]}`,
        })),
      )}
      {staff
        ? list(
            "Deliveries",
            "Nothing delivered from this project.",
            deliveries.data?.map((d) => ({
              id: d.id,
              to: href(org.id, "deliveries", d.id),
              label: d.title,
              note: d.status === "sent" ? "Sent" : "Not sent",
            })),
          )
        : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}
