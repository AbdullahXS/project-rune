import { CURRENT_SCHEMA_VERSION } from "@rune/document";
import { getPlatform } from "../../platform/index.ts";

/** One number for the whole product, from apps/desktop/src-tauri/tauri.conf.json (vite.config.ts). */
declare const __RUNE_VERSION__: string;
export const VERSION = __RUNE_VERSION__;

export const stageOf = (version: string) =>
  version.includes("-alpha") ? "Alpha" : version.includes("-beta") ? "Beta" : "Stable";

export interface Release {
  version: string;
  /** Empty while it is not released. */
  date: string;
  groups: { title: string; items: string[] }[];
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
      at.groups.at(-1)?.items.push(item[1]!.replace(/\*\*|`/g, "").replace(/ \(ADR-[^)]*\)/g, ""));
    }
  }
  return releases;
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
    { label: "Runs as", value: getPlatform().updates ? "Windows app" : "Web app" },
    { label: "Browser engine", value: shown },
    { label: "Project format", value: String(CURRENT_SCHEMA_VERSION) },
  ];
}
