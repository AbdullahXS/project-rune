/**
 * Newer versions where Rune cannot replace itself (Android, Mac): Rune looks at its public list of
 * releases and opens the page of the newest one that has a file for this system.
 */
const RELEASES = "https://api.github.com/repos/AbdullahXS/project-rune/releases?per_page=20";

/** How the file for a system ends. An iPhone takes no app from outside its store. */
const FILES: Record<string, string> = { android: ".apk", macos: ".dmg" };

export interface Release {
  version: string;
  page: string;
}

/** Whether version `a` is newer than `b`, by the rules of semver.org. */
export function isNewer(a: string, b: string): boolean {
  const split = (version: string) => {
    const [, main = "", pre] = /^(\d+\.\d+\.\d+)(?:-([\w.-]+))?/.exec(version) ?? [];
    return { main: main.split(".").map(Number), pre: pre?.split(".") ?? null };
  };
  const [x, y] = [split(a), split(b)];
  for (let i = 0; i < 3; i++) {
    const by = (x.main[i] ?? 0) - (y.main[i] ?? 0);
    if (by) return by > 0;
  }
  if (!x.pre || !y.pre) return !x.pre && !!y.pre;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === undefined || q === undefined) return q === undefined;
    if (p === q) continue;
    const [m, n] = [Number(p), Number(q)];
    if (Number.isNaN(m) || Number.isNaN(n)) return Number.isNaN(m) && (!Number.isNaN(n) || p > q);
    return m > n;
  }
  return false;
}

/** The newest release with a file for `system`, if it is newer than `current`. */
export async function newerRelease(system: string, current: string): Promise<Release | null> {
  const ending = FILES[system];
  if (!ending) return null;
  const reply = await fetch(RELEASES, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(20_000),
  });
  if (!reply.ok) throw new Error(`The list of versions answered ${reply.status}`);
  let newest: Release | null = null;
  for (const release of (await reply.json()) as {
    tag_name: string;
    html_url: string;
    draft: boolean;
    assets: { name: string }[];
  }[]) {
    const version = /^v(\d+\.\d+\.\d+.*)$/.exec(release.tag_name)?.[1];
    if (!version || release.draft || !release.assets.some((a) => a.name.endsWith(ending))) continue;
    if (!isNewer(version, newest?.version ?? current)) continue;
    newest = { version, page: release.html_url };
  }
  return newest;
}
