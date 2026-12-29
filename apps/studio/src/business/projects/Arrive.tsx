/** Where a link from a colleague, or a notice, leads: into the project, at the right place. */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client.ts";
import type { Org } from "../../api/endpoints.ts";
import type { components } from "../../api/schema";
import { arriveAt } from "../../comments/arrival.ts";
import { Button } from "../../ui/primitives.tsx";
import { ApiFailure, keys, unwrap, useOrgProjects, useWorkspaces } from "../query.ts";
import { go } from "../route.ts";
import { Empty, Failed, Loading, Page } from "../ui.tsx";
import { type Opened, prepareProject } from "./open.ts";

type Comment = components["schemas"]["ProjectCommentOut"];

const commentOf = (org_id: string, comment_id: string) =>
  unwrap<Comment>(
    api.http.call(() =>
      api.http.client.GET("/orgs/{org_id}/project-comments/{comment_id}", {
        params: { path: { org_id, comment_id } },
      }),
    ),
  );

export function Arrive({
  org,
  kind,
  id,
  page,
}: {
  org: Org;
  kind: "open" | "comment";
  id: string;
  page: string | null;
}) {
  const comment = useQuery({
    queryKey: keys.of(org.id, "comment", id),
    queryFn: () => commentOf(org.id, id),
    enabled: kind === "comment",
  });
  const projects = useOrgProjects(org.id);
  const workspaces = useWorkspaces(org.id);
  const [opened, setOpened] = useState<Extract<Opened, { ok: true }> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const began = useRef(false);

  const projectId = kind === "open" ? id : comment.data?.project_id;
  const project = projects.data?.find((p) => p.id === projectId);
  const workspace = workspaces.data?.find((w) => w.id === project?.workspace_id);
  const edit = workspace?.level === "edit" && !workspace.archived_at;

  const enter = (o: Extract<Opened, { ok: true }>) => {
    arriveAt({
      projectId: o.localId,
      page_id: comment.data?.page_id ?? page,
      node_id: comment.data?.node_id ?? null,
      threadId: comment.data ? (comment.data.parent_id ?? comment.data.id) : null,
    });
    // In place of the link, so that Back does not come through here again.
    window.location.replace(`#/p/${o.localId}`);
  };
  const open = async (toEdit: boolean) => {
    if (!project || began.current) return;
    began.current = true;
    setLooking(true);
    setProblem(null);
    const r = await prepareProject(project.id, toEdit);
    began.current = false;
    setLooking(false);
    if (!r.ok) setProblem(r.message);
    else if (r.missing > 0) setOpened(r);
    else enter(r);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once it is known what to open
  useEffect(() => {
    if (project && edit) void open(true);
  }, [project?.id, edit]);

  const failed = comment.error ?? projects.error ?? workspaces.error;
  const gone =
    (failed instanceof ApiFailure && failed.error.kind === "not_found") ||
    (projects.data && projectId && !project);
  return (
    <Page title={project?.name ?? "Project"}>
      {gone ? (
        <Empty
          title={kind === "comment" ? "This comment is gone" : "You can't open this"}
          action={<Button onPress={() => go(org.id, "projects")}>All projects</Button>}
        >
          It was deleted, or you were not given access.
        </Empty>
      ) : failed ? (
        <Failed
          error={failed}
          retry={() => {
            void comment.refetch();
            void projects.refetch();
            void workspaces.refetch();
          }}
        />
      ) : problem ? (
        <Empty
          title="It didn't open"
          action={<Button onPress={() => void open(edit)}>Try again</Button>}
        >
          {problem}
        </Empty>
      ) : opened ? (
        <Empty
          title="Some files are missing"
          action={
            <Button variant="primary" onPress={() => enter(opened)}>
              Open anyway
            </Button>
          }
        >
          {opened.missing} {opened.missing === 1 ? "image or font is" : "images or fonts are"} not
          on the server.
        </Empty>
      ) : project && workspace && !edit && !looking ? (
        <Empty
          title="View only"
          action={
            <Button variant="primary" onPress={() => void open(false)}>
              Open a copy
            </Button>
          }
        >
          It opens as a separate copy on this device. Edits you make to the copy are not saved to{" "}
          {org.name}.
        </Empty>
      ) : (
        <Loading label="Opening…" />
      )}
    </Page>
  );
}
