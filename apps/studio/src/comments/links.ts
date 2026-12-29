/** Links for colleagues. Whoever opens one has to be signed in and allowed to see the project. */
import { api } from "../api/client.ts";
import { siteUrl } from "../api/server.ts";

export type LinkTo =
  { org: string; comment: string } | { org: string; project: string; page?: string | undefined };

export function pathOf(to: LinkTo): string {
  if ("comment" in to) return `#/b/${to.org}/comment/${to.comment}`;
  const page = to.page ? `?page=${encodeURIComponent(to.page)}` : "";
  return `#/b/${to.org}/open/${to.project}${page}`;
}

/** In the Windows app the server has to say where the app is for others. */
export async function linkFor(to: LinkTo): Promise<string> {
  const said = await api.http.call(() => api.http.client.GET("/capabilities"));
  return `${siteUrl(said.ok ? said.data.app_url : undefined)}${pathOf(to)}`;
}

export async function copyLink(to: LinkTo): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(await linkFor(to));
    return true;
  } catch {
    return false;
  }
}
