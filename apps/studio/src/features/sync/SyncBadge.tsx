import { localChosen } from "../../api/local.ts";
import { BADGE_LABEL, type SyncBadge as Badge } from "../../sync/status.ts";

export function SyncBadge({ badge }: { badge: Badge }) {
  return (
    <span className="sync-badge" data-badge={badge}>
      {badge === "cloud" && localChosen() ? "Workspace only" : BADGE_LABEL[badge]}
    </span>
  );
}
