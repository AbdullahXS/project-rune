/** The activity feed in words. Only what the server recorded; unknown verbs read plainly. */
import type { Activity, Member, Org } from "../../api/endpoints.ts";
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
  "request.created": "raised a request",
  "request.accepted": "accepted a request",
  "request.declined": "declined a request",
  "request.withdrawn": "withdrew a request",
  "job.created": "created a job",
  "job.updated": "updated a job",
  "job.moved": "moved a job",
  "job.status_changed": "moved a job",
  "job.commented": "commented on a job",
  "review.opened": "asked for a review",
  "review.commented": "commented on a review",
  "review.decided": "responded to a review",
  "review.approved": "approved a review",
  "review.changes_requested": "asked for changes",
  "review.cancelled": "cancelled a review",
  "delivery.created": "started a delivery",
  "delivery.sent": "sent a delivery",
  "delivery.received": "confirmed receipt",
  "delivery.downloaded": "downloaded a delivery",
  "delivery.updated": "kept a sent file as it is",
  "delivery.replaced": "replaced a delivery",
};

export function describeActivity(a: Activity): { verb: string; subject: string } {
  const verb = PHRASES[a.verb] ?? a.verb.replace(/[._]/g, " ");
  const named = a.meta.name ?? a.meta.title;
  const subject = typeof named === "string" ? named : "";
  return { verb, subject };
}

export function activityText(a: Activity, members: Member[] | undefined): string {
  const m = members?.find((x) => x.user_id === a.actor_id);
  const who =
    a.actor_name || (a.actor_id ? (m ? m.display_name || m.email : "Someone") : "A visitor");
  const { verb, subject } = describeActivity(a);
  return `${who} ${verb}${subject ? ` ${subject}` : ""}`;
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
  const who = (id: string | null, name: string | null | undefined) => {
    if (id && id === me) return "You";
    if (name) return name;
    const m = members.data?.find((x) => x.user_id === id);
    return m ? m.display_name || m.email : "Someone";
  };
  return (
    <Load query={query}>
      {(page) => {
        const items = page.items
          .filter((a) => !workspaceIds || (a.workspace_id && workspaceIds.has(a.workspace_id)))
          .slice(0, limit);
        if (items.length === 0) return <p className="hint">No activity</p>;
        return (
          <ul className="bz-feed">
            {items.map((a) => {
              const { verb, subject } = describeActivity(a);
              return (
                <li key={a.id}>
                  <span>
                    {who(a.actor_id, a.actor_name)} {verb}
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
