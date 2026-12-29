/** On the start page: the projects of one organisation, with the same table as in its own area. */
import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { editableWorkspaces } from "../../business/permissions.ts";
import { NewOrgProject } from "../../business/projects/dialogs.tsx";
import { ProjectTable } from "../../business/projects/ProjectTable.tsx";
import { queryClient, useOrgProjects, useWorkspaces } from "../../business/query.ts";
import { href } from "../../business/route.ts";
import { Empty, Load } from "../../business/ui.tsx";
import { Button } from "../../ui/primitives.tsx";
import "../../business/business.css";

function Team({ org, query }: { org: Org; query: string }) {
  const projects = useOrgProjects(org.id);
  const canCreate = editableWorkspaces(useWorkspaces(org.id).data ?? []).length > 0;
  const [creating, setCreating] = useState(false);
  const needle = query.trim().toLocaleLowerCase();
  return (
    <>
      <div className="home-team">
        {canCreate ? (
          <Button variant="primary" onPress={() => setCreating(true)}>
            New team project
          </Button>
        ) : null}
        <a className="btn btn-ghost" href={href(org.id, "home")}>
          Open {org.name}
        </a>
      </div>
      <Load query={projects}>
        {(all) => {
          const shown = all.filter((p) => p.name.toLocaleLowerCase().includes(needle));
          if (all.length === 0) return <Empty title="No shared projects yet" />;
          return shown.length ? (
            <ProjectTable org={org} projects={shown} />
          ) : (
            <p className="home-note">No matches</p>
          );
        }}
      </Load>
      {creating ? <NewOrgProject org={org} onClose={() => setCreating(false)} /> : null}
    </>
  );
}

export default function TeamProjects(props: { org: Org; query: string }) {
  return (
    <QueryClientProvider client={queryClient}>
      <Team {...props} />
    </QueryClientProvider>
  );
}
