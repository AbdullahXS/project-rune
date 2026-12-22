import { BADGE_LABEL, type SyncBadge as Badge } from "../../sync/status.ts";

export function SyncBadge({ badge }: { badge: Badge }) {
  return (
    <span className="sync-badge" data-badge={badge}>
      {BADGE_LABEL[badge]}
    </span>
  );
}
