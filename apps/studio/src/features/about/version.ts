import { CURRENT_SCHEMA_VERSION } from "@rune/document";
import { offersServer } from "../../api/server.ts";
import { SERVER_WORDS } from "../../help/words.ts";
import { appName } from "../../platform/device.ts";

/** One number for the whole product, from apps/desktop/src-tauri/tauri.conf.json (vite.config.ts). */
declare const __RUNE_VERSION__: string;
export const VERSION = __RUNE_VERSION__;

export const stageOf = (version: string) =>
  version.includes("-alpha") ? "Alpha" : version.includes("-beta") ? "Beta" : "Stable";

/** A line of news; `lead` is its bold beginning. */
export interface NewsLine {
  lead: string;
  text: string;
}

function newsLine(raw: string): NewsLine {
  const line = raw.replace(/`/g, "").replace(/ \(ADR-[^)]*\)/g, "");
  const lead = /^\*\*(.+?)\*\*/.exec(line);
  return {
    lead: lead?.[1] ?? "",
    text: line.slice(lead?.[0].length ?? 0).replace(/\*\*/g, ""),
  };
}

export interface Release {
  version: string;
  /** Empty while it is not released. */
  date: string;
  /** The paragraph above the groups. */
  intro?: NewsLine;
  groups: { title: string; items: NewsLine[] }[];
}

/** Reads CHANGELOG.md: `## [version] - date`, `### group`, `- item`. */
export function parseChangelog(text: string): Release[] {
  const releases: Release[] = [];
  for (const line of text.split(/\r?\n/)) {
    const release = /^## \[([^\]]+)\](?: - (\S+))?/.exec(line);
    if (release) {
      releases.push({ version: release[1]!, date: release[2] ?? "", groups: [] });
      continue;
    }
    const at = releases.at(-1);
    if (!at) continue;
    const group = /^### (.+)/.exec(line);
    const item = /^- (.+)/.exec(line);
    if (group) at.groups.push({ title: group[1]!, items: [] });
    else if (item) {
      if (at.groups.length === 0) at.groups.push({ title: "", items: [] });
      at.groups.at(-1)?.items.push(newsLine(item[1]!));
    } else if (line.trim() && at.groups.length === 0 && !at.intro) at.intro = newsLine(line);
  }
  return releases;
}

/** The news without what needs a server, for an app that has none (ADR-0060). */
export function newsFor(releases: readonly Release[]): Release[] {
  if (offersServer()) return [...releases];
  const told = (line: NewsLine) => !SERVER_WORDS.test(`${line.lead} ${line.text}`);
  return releases.map(({ intro, groups, ...release }) => ({
    ...release,
    ...(intro && told(intro) && { intro }),
    groups: groups
      .filter((g) => !SERVER_WORDS.test(g.title))
      .map((g) => ({ ...g, items: g.items.filter(told) }))
      .filter((g) => g.items.length > 0),
  }));
}

export interface Fact {
  label: string;
  value: string;
}

/** What someone who helps needs to know. Nothing about the person or their work. */
export function facts(agent = navigator.userAgent): Fact[] {
  const browser = /(Edg|Firefox|Chrome|Version)\/(\d+)/.exec(agent);
  const names: Record<string, string> = { Edg: "Edge", Version: "Safari" };
  // Chrome and Edge both say Chrome first; Edge adds its own name at the end.
  const edge = /Edg\/(\d+)/.exec(agent);
  const shown = edge
    ? `Edge ${edge[1]}`
    : browser
      ? `${names[browser[1]!] ?? browser[1]} ${browser[2]}`
      : "Unknown";
  return [
    { label: "Version", value: VERSION },
    { label: "Stage", value: stageOf(VERSION) },
    { label: "Runs as", value: appName() },
    { label: "Browser engine", value: shown },
    { label: "Project format", value: String(CURRENT_SCHEMA_VERSION) },
  ];
}
