import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import {
  DialogTrigger,
  Popover,
  Button as RacButton,
  Dialog as RacDialog,
} from "react-aria-components";
import type { Notification } from "../../api/endpoints.ts";
import { timeAgo } from "../../features/projects/format.ts";
import { useLive } from "../../sync/presence.ts";
import { Button } from "../../ui/primitives.tsx";
import { endpoints, keys, unwrap } from "../query.ts";
import { go } from "../route.ts";

/** Where a notification points, when there is a screen for it. */
export function notificationTarget(n: Notification): string[] | null {
  if (!n.org_id) return null;
  if (n.object_type === "workspace" || n.object_type === "project") return [n.org_id, "projects"];
  if (n.object_type === "resource") return [n.org_id, "resources"];
  if (n.object_type === "comment" && n.object_id) return [n.org_id, "comment", n.object_id];
  if (n.object_type === "job" && n.object_id) return [n.org_id, "production", n.object_id];
  if (n.object_type === "review" && n.object_id) return [n.org_id, "reviews", n.object_id];
  if (n.object_type === "delivery" && n.object_id) return [n.org_id, "deliveries", n.object_id];
  if (n.object_type === "request" && n.object_id)
    return [n.org_id, "production", `request-${n.object_id}`];
  if (n.kind === "member.links_open") return [n.org_id, "team"];
  return [n.org_id, "home"];
}

export function Notifications() {
  const client = useQueryClient();
  const live = useLive();
  const query = useQuery({
    queryKey: keys.notifications,
    queryFn: () => unwrap(endpoints.notifications.list()),
    refetchInterval: live ? false : 60_000,
  });
  const items = query.data?.items ?? [];
  const unread = items.filter((n) => !n.read_at).length;
  const refresh = () => client.invalidateQueries({ queryKey: keys.notifications });

  return (
    <DialogTrigger>
      <RacButton
        className="btn btn-icon bz-bell"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      >
        <Bell size={16} strokeWidth={1.75} aria-hidden />
        {unread ? (
          <span className="bz-count" aria-hidden>
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </RacButton>
      <Popover className="pop bz-pop" placement="bottom start">
        <RacDialog aria-label="Notifications">
          {({ close }) => (
            <>
              <div className="bz-pop-head">
                <h2>Notifications</h2>
                {unread ? (
                  <Button
                    variant="ghost"
                    onPress={() => void endpoints.notifications.readAll().then(refresh)}
                  >
                    Mark all read
                  </Button>
                ) : null}
              </div>
              {query.error && !query.data ? (
                <p className="hint">{query.error.message}</p>
              ) : items.length === 0 ? (
                <p className="hint">No notifications</p>
              ) : (
                <ul className="bz-notes">
                  {items.map((n) => (
                    <li key={n.id}>
                      <RacButton
                        className="bz-note"
                        data-unread={n.read_at ? undefined : ""}
                        onPress={() => {
                          if (!n.read_at) void endpoints.notifications.read(n.id).then(refresh);
                          const target = notificationTarget(n);
                          if (target) go(...target);
                          close();
                        }}
                      >
                        <span>
                          {n.title}
                          {n.read_at ? null : <span className="bz-sr"> (unread)</span>}
                        </span>
                        {n.body ? <small>{n.body}</small> : null}
                        <small>{timeAgo(n.created_at)}</small>
                      </RacButton>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </RacDialog>
      </Popover>
    </DialogTrigger>
  );
}
