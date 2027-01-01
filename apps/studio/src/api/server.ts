import { invoke, isTauri } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";
import { localBase, localChosen, localLeft } from "./local.ts";

const KEY = "rune.server";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** An address the desktop app may send credentials to: HTTPS, or plain HTTP on this computer. */
export function parseServer(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const secure =
    url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
  if (!secure || url.username || url.password) return null;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/** Finds the API behind the address a person knows: the site (`/api`) or the API itself. */
export async function findApi(input: string, get: typeof fetch = fetch): Promise<string | null> {
  const server = parseServer(input);
  if (!server) return null;
  for (const base of [`${server}/api`, server]) {
    try {
      const res = await get(`${base}/health`, {
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      const body = res.ok ? ((await res.json()) as { status?: string }) : null;
      if (body?.status === "ok") return base;
    } catch {
      // Not here; try the next one.
    }
  }
  return null;
}

/** The API this app talks to. In the desktop app a person can choose it; null = none chosen yet. */
export function apiBase(): string | null {
  const built = import.meta.env.VITE_API_URL;
  const fallback = typeof built === "string" && built ? built : null;
  if (!isTauri()) return fallback ?? "/api";
  if (localChosen()) return localBase();
  return parseServer(kept(KEY) ?? "") ?? fallback;
}

/** What this device keeps under a name; null as well where storage is refused. */
function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

// What the app offers (ADR-0060). Nobody runs a server for the app as people download or open it,
// so whatever needs one is shown only where there is one.

/** Projects here have a copy on a server. Learned after the start, and never taken back. */
let linked = false;
const waiting = new Set<() => void>();
export function foundLinked(): void {
  linked = true;
  for (const tell of waiting) tell();
}

/** Built for a server of one's own (`VITE_RUNE_SERVER=1`, or an address given to the build). */
const builtForServer = () =>
  import.meta.env.VITE_RUNE_SERVER === "1" || Boolean(import.meta.env.VITE_API_URL);

/** This device already works with a server: it is not taken away by an update. */
function usesServer(): boolean {
  // Links made by the workspace on this computer lead to no server.
  if (localChosen()) return false;
  if (!isTauri()) return linked || kept("rune.business.org") !== null;
  return parseServer(kept(KEY) ?? "") !== null || (linked && !localLeft());
}

/** A server may be spoken of: signing in, its address, copies on it. False as people get the app. */
export const offersServer = (): boolean => builtForServer() || usesServer();

/** There are workspaces: on a server, or the one on this computer. `#/b/` leads to them. */
export const hasWorkspace = (): boolean => localChosen() || offersServer();

/**
 * Work here can reach other people: links, invitations, publishing, comments. The workspace on this
 * computer answers nobody but this computer.
 */
export const reachesOthers = (): boolean => offersServer() && !localChosen();

/** What the place of the copies is called, as in "Not in the …". */
export const copyPlace = () => (localChosen() ? "workspace" : "cloud");

/** One of the three questions above, asked again when the answer may have changed. */
export const useOffer = (question: () => boolean): boolean =>
  useSyncExternalStore(listen, question);

function listen(tell: () => void) {
  waiting.add(tell);
  return () => void waiting.delete(tell);
}

/**
 * Where links for other people start. In the browser that is this page; the Windows app's own address
 * means nothing elsewhere, so there it is the site the server names.
 */
export function siteUrl(named?: string): string {
  if (!isTauri()) return `${window.location.origin}${window.location.pathname}`;
  return `${(named ?? apiBase() ?? "").replace(/\/api$/, "").replace(/\/+$/, "")}/`;
}

/** Shows another site: in the Windows app in the person's browser, never in place of the app. */
export async function visit(url: string): Promise<void> {
  if (isTauri()) await invoke("plugin:opener|open_url", { url });
  else window.location.assign(url);
}

export const saveServer = (base: string) => localStorage.setItem(KEY, base);
