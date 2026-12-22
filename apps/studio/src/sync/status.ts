import type { RemoteProjectSummary } from "../api/client.ts";
import type { ProjectSummary } from "../platform/types.ts";

export type SyncBadge = "local" | "synced" | "dirty" | "conflict" | "cloud";

export const BADGE_LABEL: Record<SyncBadge, string> = {
  local: "Local only",
  synced: "Synced",
  dirty: "Changes not synced",
  conflict: "Conflict",
  cloud: "Cloud only",
};

/** Works for legacy summaries too: no `cloud` means a plain local project. */
export function badgeFor(local: ProjectSummary): SyncBadge {
  const cloud = local.cloud;
  if (!cloud) return "local";
  if (cloud.conflict) return "conflict";
  return cloud.dirtySinceSync ? "dirty" : "synced";
}

export interface ProjectRow {
  key: string;
  name: string;
  kind: string;
  updatedAt: string;
  badge: SyncBadge;
  /** Present when a copy exists in this browser. */
  local?: ProjectSummary;
  /** Present when the cloud list is loaded and contains the project. */
  remote?: RemoteProjectSummary;
}

/** Merge IndexedDB summaries with the cloud list (null when signed out / offline / not loaded). */
export function mergeProjects(
  local: ProjectSummary[],
  remote: RemoteProjectSummary[] | null,
): ProjectRow[] {
  const linked = new Set<string>();
  const rows: ProjectRow[] = local.map((l) => {
    if (l.cloud) linked.add(l.cloud.remoteId);
    const r = l.cloud ? remote?.find((x) => x.id === l.cloud?.remoteId) : undefined;
    return {
      key: `l:${l.id}`,
      name: l.name,
      kind: l.kind,
      updatedAt: l.updatedAt,
      badge: badgeFor(l),
      local: l,
      ...(r && { remote: r }),
    };
  });
  for (const r of remote ?? []) {
    if (linked.has(r.id)) continue;
    rows.push({
      key: `r:${r.id}`,
      name: r.name,
      kind: r.kind,
      updatedAt: r.updated_at,
      badge: "cloud",
      remote: r,
    });
  }
  return rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}
