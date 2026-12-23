import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { Button } from "../../ui/primitives.tsx";
import type { SectionProps } from "../nav.ts";
import { atLeast } from "../permissions.ts";
import { useClients, useOrgProjects, useWorkspaces } from "../query.ts";
import { href } from "../route.ts";
import { Empty, Load, Page, Select } from "../ui.tsx";
import ClientDetail from "./ClientDetail.tsx";
import { ClientDialog } from "./ClientDialog.tsx";
import { Workspaces } from "./Workspaces.tsx";

function ClientList({ org }: { org: Org }) {
  const manager = atLeast(org.role, "manager");
  const clients = useClients(org.id);
  const workspaces = useWorkspaces(org.id);
  const projects = useOrgProjects(org.id);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");

  const counts = (clientId: string) => {
    const ids = new Set(workspaces.data?.filter((w) => w.client_id === clientId).map((w) => w.id));
    return {
      workspaces: ids.size,
      projects: projects.data?.filter((p) => p.workspace_id && ids.has(p.workspace_id)).length ?? 0,
    };
  };

  return (
    <Page
      title="Clients"
      context="The people you work for, with their workspaces and projects."
      actions={
        manager ? (
          <Button variant="primary" onPress={() => setCreating(true)}>
            New client
          </Button>
        ) : null
      }
    >
      <Load query={clients}>
        {(all) => {
          if (all.length === 0)
            return (
              <Empty
                title="No clients yet"
                action={
                  manager ? <Button onPress={() => setCreating(true)}>New client</Button> : null
                }
              >
                {manager
                  ? "Add a client, give them a workspace, then invite their contact as a guest."
                  : "A manager adds clients."}
              </Empty>
            );
          const needle = query.trim().toLocaleLowerCase();
          const shown = all.filter(
            (c) =>
              (status === "all" || c.status === status) &&
              `${c.name} ${c.contact_name} ${c.contact_email}`.toLocaleLowerCase().includes(needle),
          );
          return (
            <>
              <div className="bz-filters">
                <input
                  type="search"
                  className="input"
                  aria-label="Search clients"
                  placeholder="Search clients"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <Select
                  hideLabel
                  label="Status"
                  value={status}
                  onChange={setStatus}
                  options={[
                    { value: "active", label: "Active" },
                    { value: "archived", label: "Archived" },
                    { value: "all", label: "All" },
                  ]}
                />
              </div>
              {shown.length === 0 ? (
                <p className="hint">No client matches.</p>
              ) : (
                <table className="bz-table">
                  <thead>
                    <tr>
                      <th scope="col">Client</th>
                      <th scope="col" className="bz-wide">
                        Contact
                      </th>
                      <th scope="col">Work</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((c) => {
                      const n = counts(c.id);
                      return (
                        <tr key={c.id} data-muted={c.status === "archived" || undefined}>
                          <td>
                            <a className="bz-primary" href={href(org.id, "clients", c.id)}>
                              {c.name}
                            </a>
                            {c.status === "archived" ? <small>Archived</small> : null}
                          </td>
                          <td className="bz-wide">
                            {c.contact_name || "—"}
                            {c.contact_email ? <small>{c.contact_email}</small> : null}
                          </td>
                          <td>
                            {n.projects} {n.projects === 1 ? "project" : "projects"}
                            <small>
                              {n.workspaces} {n.workspaces === 1 ? "workspace" : "workspaces"}
                            </small>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </>
          );
        }}
      </Load>
      <Workspaces org={org} clientId={null} title="Internal workspaces" />
      {creating ? (
        <ClientDialog org={org} client={null} onClose={() => setCreating(false)} />
      ) : null}
    </Page>
  );
}

export default function Clients({ org, id }: SectionProps) {
  return id ? <ClientDetail org={org} clientId={id} /> : <ClientList org={org} />;
}
