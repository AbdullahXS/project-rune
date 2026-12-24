import { workspaceInfo } from "../../workspaces/registry.ts";

export function timeAgo(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString();
}

export const KIND_LABEL = { website: "Website", ui: "UI design", graphic: "Graphic" } as const;

/** What a project is, by its workspace; projects from before there were any go by their kind. */
export const typeLabel = (p: { kind: string; workspace?: string | undefined }): string =>
  workspaceInfo(p.workspace ?? "")?.label ??
  KIND_LABEL[p.kind as keyof typeof KIND_LABEL] ??
  p.kind;
