/** The activity feed in words. Only what the server recorded; unknown verbs read plainly. */
import type { Activity, Org } from "../../api/endpoints.ts";
import { timeAgo } from "../../features/projects/format.ts";
import { useSession } from "../../sync/hooks.ts";
import { atLeast } from "../permissions.ts";
import { useActivity, useMembers } from "../query.ts";
import { Load } from "../ui.tsx";

const PHRASES: Record<string, string> = {
  "organisation.created": "created the organisation",
  "invitation.created": "sent an invitation",
  "invitation.accepted": "accepted an invitation",
  "member.joined": "joined",
  "member.updated": "changed a member",
  "member.removed": "removed a member",
  "member.left": "left the organisation",
  "workspace.created": "created a workspace",
  "project.created": "created a project",
  "project.moved_in": "moved a project in",
  "project.deleted": "deleted a project",
  "resource.created": "added a file",
  "resource.updated": "updated a file",
  "resource.deleted": "deleted a file",
};

export function describeActivity(a: Activity): { verb: string; subject: string } {
  const verb = PHRASES[a.verb] ?? a.verb.replace(/[._]/g, " ");
  const subject = typeof a.meta.name === "string" ? a.meta.name : "";
  return { verb, subject };
}

export function ActivityList({
  org,
  workspaceIds,
  limit = 12,
}: {
  org: Org;
  workspaceIds?: Set<string>;
  limit?: number;
}) {
  const me = useSession().user?.id;
  const query = useActivity(org.id);
  // Guests may not list members, so others are "someone" to them.
  const members = useMembers(org.id, atLeast(org.role, "viewer"));
  const who = (id: string | null) => {
    if (id && id === me) return "You";
    const m = members.data?.find((x) => x.user_id === id);
    return m ? m.display_name || m.email : "Someone";
  };
  return (
    <Load query={query}>
      {(page) => {
        const items = page.items
          .filter((a) => !workspaceIds || (a.workspace_id && workspaceIds.has(a.workspace_id)))
          .slice(0, limit);
        if (items.length === 0) return <p className="hint">Nothing has happened here yet.</p>;
        return (
          <ul className="bz-feed">
            {items.map((a) => {
              const { verb, subject } = describeActivity(a);
              return (
                <li key={a.id}>
                  <span>
                    {who(a.actor_id)} {verb}
                    {subject ? <strong> {subject}</strong> : null}
                  </span>
                  <time dateTime={a.created_at}>{timeAgo(a.created_at)}</time>
                </li>
              );
            })}
          </ul>
        );
      }}
    </Load>
  );
}
