import {
  commit,
  type Operation,
  type RuneDocument,
  TOKEN_GROUPS,
  type TokenGroup,
  type VisualDNA,
} from "@rune/document";
import { sameJson } from "./operations.ts";

export interface DnaDiffEntry {
  path: string;
  change: "added" | "changed" | "removed" | "kept-in-use";
  before?: unknown;
  after?: unknown;
}

const SETTING_SECTIONS = ["motion", "illustration", "icons", "layout"] as const;

/** Deletion order: dependants (text) before their dependencies (font). */
const DELETE_ORDER: readonly TokenGroup[] = [
  "text",
  "color",
  "space",
  "radius",
  "shadow",
  "duration",
  "easing",
  "font",
];

interface Plan {
  ops: Operation[];
  diff: DnaDiffEntry[];
}

const group = (dna: VisualDNA, g: TokenGroup) => dna[g] as Record<string, unknown>;

function plan(current: VisualDNA, target: VisualDNA, doc?: RuneDocument): Plan {
  const diff: DnaDiffEntry[] = [];
  const writes: Operation[] = [];
  const removals: { path: string; group: TokenGroup; before: unknown }[] = [];

  for (const g of TOKEN_GROUPS) {
    const cur = group(current, g);
    const tgt = group(target, g);
    for (const [key, after] of Object.entries(tgt)) {
      const path = `${g}.${key}`;
      if (!Object.hasOwn(cur, key)) {
        diff.push({ path, change: "added", after });
      } else if (!sameJson(cur[key], after)) {
        diff.push({ path, change: "changed", before: cur[key], after });
      } else continue;
      writes.push({ type: "token.upsert", params: { group: g, key, value: after } });
    }
  }
  // Fonts must exist before text styles that use them (token.upsert validates this).
  const rank = (op: Operation) => (op.type === "token.upsert" ? groupRank(op) : 99);
  writes.sort((a, b) => rank(a) - rank(b));

  const settings: Record<string, unknown> = {};
  for (const section of SETTING_SECTIONS) {
    if (!sameJson(current[section], target[section])) {
      diff.push({
        path: section,
        change: "changed",
        before: current[section],
        after: target[section],
      });
      settings[section] = structuredClone(target[section]);
    }
  }
  if (Object.keys(settings).length > 0) writes.push({ type: "dna.update", params: settings });

  for (const g of DELETE_ORDER) {
    const cur = group(current, g);
    const tgt = group(target, g);
    for (const key of Object.keys(cur)) {
      if (!Object.hasOwn(tgt, key))
        removals.push({ path: `${g}.${key}`, group: g, before: cur[key] });
    }
  }

  const ops = [...writes];
  if (!doc) {
    for (const r of removals) diff.push({ path: r.path, change: "removed", before: r.before });
    return { ops, diff };
  }

  // Replay on the real document: a deletion the document rejects as IN_USE is kept.
  let sim = commit({ ...doc, dna: current }, writes, { actor: "user" });
  if (!sim.ok) throw new Error(`Brand kit cannot be applied: ${sim.error.message}`);
  let simDoc = sim.doc;
  for (const r of removals) {
    const del: Operation = { type: "token.delete", params: { path: r.path } };
    sim = commit(simDoc, [del], { actor: "user" });
    if (sim.ok) {
      simDoc = sim.doc;
      ops.push(del);
      diff.push({ path: r.path, change: "removed", before: r.before });
    } else if (sim.error.code === "IN_USE") {
      diff.push({ path: r.path, change: "kept-in-use", before: r.before });
    } else {
      throw new Error(`Brand kit cannot be applied: ${sim.error.message}`);
    }
  }
  return { ops, diff };
}

function groupRank(op: Operation): number {
  const g = (op.params as { group: TokenGroup }).group;
  return TOKEN_GROUPS.indexOf(g);
}

/** Differences between two DNAs. With `doc`, deletions of tokens still in use are `kept-in-use`. */
export function diffDNA(current: VisualDNA, target: VisualDNA, doc?: RuneDocument): DnaDiffEntry[] {
  return plan(current, target, doc).diff;
}

/**
 * Brand-kit apply as one operation list: upsert added/changed tokens, update settings, delete
 * tokens missing from the target unless the document references them (never breaks a document).
 * `dna.source` is bookkeeping and is not copied.
 */
export function applyDnaOperations(
  doc: RuneDocument,
  target: VisualDNA,
): { ops: Operation[]; diff: DnaDiffEntry[] } {
  return plan(doc.dna, target, doc);
}
