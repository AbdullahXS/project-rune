/** What a permission reaches that its name does not say. */
export const reachOf = (scope: string): string | undefined =>
  scope === "projects:read"
    ? "All texts, tables and pages of your projects, hidden ones too."
    : undefined;

/** A permission in words, the same for access keys and extensions. */
export function describeScope(scope: string) {
  if (scope === "workspaces:read") return "See workspace names and their clients";
  const [area, verb] = scope.split(":");
  return `${verb === "write" ? "Change" : "Read"} ${area}`;
}
