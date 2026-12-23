import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { Button } from "../../ui/primitives.tsx";
import { ActivityList } from "../home/activity.tsx";
import { atLeast } from "../permissions.ts";
import { ProjectTable } from "../projects/ProjectTable.tsx";
import { endpoints, keys, unwrap, useAction, useOrgProjects, useWorkspaces } from "../query.ts";
import { go, href } from "../route.ts";
import { ConfirmDialog, Empty, Load, Notice, Page, Section } from "../ui.tsx";
import { ClientDialog } from "./ClientDialog.tsx";
import { Workspaces } from "./Workspaces.tsx";

export default function ClientDetail({ org, clientId }: { org: Org; clientId: string }) {
  const manager = atLeast(org.role, "manager");
  const query = useQuery({
    queryKey: keys.of(org.id, "clients", clientId),
    queryFn: () => unwrap(endpoints.clients.get(org.id, clientId)),
  });
  const workspaces = useWorkspaces(org.id);
  const projects = useOrgProjects(org.id);
  const change = useAction(keys.of(org.id, "clients"));
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const mine = new Set(workspaces.data?.filter((w) => w.client_id === clientId).map((w) => w.id));

  return (
    <Load query={query}>
      {(client) => (
        <Page
          title={client.name}
          context={
            <>
              <a href={href(org.id, "clients")}>Clients</a>
              {client.status === "archived" ? " · Archived" : " · Active"}
            </>
          }
          actions={
            manager ? (
              <>
                <Button onPress={() => setEditing(true)}>Edit</Button>
                <Button
                  isDisabled={change.busy}
                  onPress={() =>
                    void change.run(() =>
                      endpoints.clients.update(org.id, client.id, {
                        status: client.status === "active" ? "archived" : "active",
                      }),
                    )
                  }
                >
                  {client.status === "active" ? "Archive" : "Restore"}
                </Button>
                {atLeast(org.role, "admin") && workspaces.data && mine.size === 0 ? (
                  <Button variant="danger" onPress={() => setDeleting(true)}>
                    Delete
                  </Button>
                ) : null}
              </>
            ) : null
          }
        >
          {change.error ? <Notice tone="error">{change.error}</Notice> : null}
          <dl className="bz-facts">
            <dt>Contact</dt>
            <dd>{client.contact_name || "Not set"}</dd>
            <dt>Email</dt>
            <dd>
              {client.contact_email ? (
                <a href={`mailto:${client.contact_email}`}>{client.contact_email}</a>
              ) : (
                "Not set"
              )}
            </dd>
            <dt>Notes</dt>
            <dd className="bz-pre">{client.notes || "None"}</dd>
          </dl>
          <Workspaces org={org} clientId={client.id} />
          <Section title="Projects">
            <Load query={projects}>
              {(all) => {
                const list = all.filter((p) => p.workspace_id && mine.has(p.workspace_id));
                return list.length ? (
                  <ProjectTable org={org} projects={list} />
                ) : (
                  <Empty
                    title="No projects for this client"
                    action={<Button onPress={() => go(org.id, "projects")}>Go to Projects</Button>}
                  >
                    Create one in one of this client's workspaces.
                  </Empty>
                );
              }}
            </Load>
          </Section>
          <Section title="Recent activity">
            <ActivityList org={org} workspaceIds={mine} />
          </Section>
          {editing ? (
            <ClientDialog org={org} client={client} onClose={() => setEditing(false)} />
          ) : null}
          {deleting ? (
            <ConfirmDialog
              title={`Delete ${client.name}?`}
              body={<p>The client record and its notes are removed. This cannot be undone.</p>}
              confirmLabel="Delete client"
              onConfirm={async () => {
                const done = await change.run(() => endpoints.clients.remove(org.id, client.id));
                if (done) go(org.id, "clients");
                return null;
              }}
              onClose={() => setDeleting(false)}
            />
          ) : null}
        </Page>
      )}
    </Load>
  );
}
