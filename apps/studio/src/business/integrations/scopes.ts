/** A permission in words, the same for access keys and extensions. */
export function describeScope(scope: string) {
  if (scope === "workspaces:read") return "See workspace names and their clients";
  const [area, verb] = scope.split(":");
  return `${verb === "write" ? "Change" : "Read"} ${area}`;
}
