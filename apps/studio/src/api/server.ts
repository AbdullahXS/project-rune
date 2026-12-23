import { invoke, isTauri } from "@tauri-apps/api/core";
import { localBase, localChosen } from "./local.ts";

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
  let chosen: string | null = null;
  try {
    chosen = parseServer(localStorage.getItem(KEY) ?? "");
  } catch {}
  return chosen ?? fallback;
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
