/** The activity feed in words. Only what the server recorded; unknown verbs read plainly. */
import type { Activity, Member, Org } from "../../api/endpoints.ts";
import { timeAgo } from "../../features/projects/format.ts";
import { useSession } from "../../sync/hooks.ts";
import { atLeast } from "../permissions.ts";
import { useActivity, useMembers } from "../query.ts";
import { Load } from "../ui.tsx";

/** What stands in brackets is said only when a name follows. */
export const PHRASES: Record<string, string> = {
  "organisation.created": "created the organisation",
  "invitation.created": "sent an invitation",
  "member.joined": "joined the organisation",
  "member.updated": "changed a member",
  "member.removed": "removed a member",
  "member.left": "left the organisation",
  "workspace.created": "created a workspace",
  "project.created": "created a project",
  "project.commented": "commented in",
  "project.moved_in": "moved in a project",
  "project.deleted": "deleted a project",
  "project.restored": "brought back a project",
  "project.published": "published a project",
  "project.unpublished": "took a site offline",
  "project.version_deleted": "deleted a published version",
  "resource.restored": "brought back a file",
  "resource.created": "added a file",
  "resource.updated": "updated a file",
  "resource.deleted": "deleted a file",
  "request.submitted": "sent a request",
  "request.accepted": "accepted a request",
  "request.declined": "declined a request",
  "request.withdrawn": "withdrew a request",
  "job.created": "created a job",
  "job.updated": "updated a job",
  "job.moved": "moved a job",
  "job.commented": "commented on a job",
  "review.opened": "asked for a review",
  "review.commented": "commented on a review",
  "review.new_round": "started a new round of a review",
  "review.decision": "answered a review",
  "review.approved": "approved a review",
  "review.changes_requested": "asked for changes( to)",
  "review.cancelled": "cancelled a review",
  "delivery.created": "started a delivery",
  "delivery.sent": "sent a delivery",
  "delivery.received": "confirmed receipt( of)",
  "delivery.downloaded": "downloaded a delivery",
  "delivery.updated": "changed a delivery",
  "delivery.replaced": "replaced a delivery",
  "share_link.created": "created a share link",
  "share_link.revoked": "ended a share link",
  "api_key.created": "made an API key",
  "api_key.revoked": "ended an API key",
  "integration.configured": "set up a connection",
  "integration.removed": "removed a connection",
  "extension.installed": "installed an extension",
  "extension.updated": "updated an extension",
  "extension.enabled": "turned on an extension",
  "extension.disabled": "turned off an extension",
  "extension.uninstalled": "removed an extension",
  "extension.configured": "set up an extension",
  "webhook.created": "added a webhook",
  "webhook.updated": "changed a webhook",
  "webhook.deleted": "removed a webhook",
  "webhook.secret_rotated": "renewed the secret of a webhook",
};

export function describeActivity(a: Activity): { verb: string; subject: string } {
  const named = a.meta.name ?? a.meta.title;
  const subject = typeof named === "string" ? named : "";
  const verb = (PHRASES[a.verb] ?? a.verb.replace(/[._]/g, " ")).replace(
    /\((.*)\)/,
    subject ? "$1" : "",
  );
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
