import type { Method } from "./protocol.ts";

const AREAS = [
  "workspaces",
  "projects",
  "resources",
  "clients",
  "requests",
  "jobs",
  "reviews",
  "deliveries",
];
const READ_ONLY = ["workspaces", "clients", "reviews", "deliveries"];
const OPEN = ["/v1/me"];

/**
 * The permission a call needs: a scope name, `null` when any caller may make it, or
 * `undefined` when it is not an API call at all. The server enforces the same rules.
 */
export function scopeFor(method: Method, path: string): string | null | undefined {
  if (!isApiPath(path)) return undefined;
  if (OPEN.includes(path)) return method === "GET" ? null : undefined;
  const area = path.split("/")[2] ?? "";
  if (!AREAS.includes(area)) return undefined;
  if (method === "GET") return `${area}:read`;
  return READ_ONLY.includes(area) ? undefined : `${area}:write`;
}

/** Plain `/v1/...` paths only: nothing a URL parser could turn into another path or host. */
export function isApiPath(path: string): boolean {
  return /^\/v1(\/[A-Za-z0-9_-]+)+$/.test(path);
}
