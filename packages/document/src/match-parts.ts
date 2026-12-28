import type { RuneNode } from "./schema/nodes.ts";

/**
 * Finds the same parts in two versions of a component. Neither position nor name alone will do:
 * people reorder, insert, rename and leave parts unnamed. Every possible pair is given a score
 * from all the evidence there is, and the pairs are chosen together for the best total (an
 * optimal assignment), so one part cannot take the partner that another fits better.
 */

/** Above this many parts of one kind, pairs are taken best first, which is nearly as good. */
const EXACT_LIMIT = 200;

const KINDS: Record<string, string> = {
  text: "words",
  heading: "words",
  link: "words",
  button: "words",
  vector: "drawing",
  icon: "drawing",
  section: "box",
  frame: "box",
};
const kindOf = (node: RuneNode) => KINDS[node.type] ?? node.type;

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Shared pairs of letters: 1 for the same words, 0 for nothing in common. */
function likeness(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const pairs = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const pair = a.slice(i, i + 2);
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
  }
  let shared = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const left = pairs.get(b.slice(i, i + 2)) ?? 0;
    if (left > 0) {
      shared++;
      pairs.set(b.slice(i, i + 2), left - 1);
    }
  }
  return (2 * shared) / (a.length + b.length - 2);
}

interface Part {
  node: RuneNode;
  name: string;
  words: string;
  /** What it shows: a component or a file. */
  shows: string | null;
  /** Its place among the parts, from 0 to 1. */
  at: number;
}

function describe(nodes: readonly RuneNode[]): Part[] {
  return nodes.map((node, i) => {
    const props = node.props as { text?: string; label?: string; assetId?: string | null };
    return {
      node,
      name: plain(node.name ?? ""),
      words: plain((props.text ?? props.label ?? "").slice(0, 200)),
      shows: node.type === "instance" ? node.props.componentId : (props.assetId ?? null),
      at: nodes.length > 1 ? i / (nodes.length - 1) : 0,
    };
  });
}

function score(a: Part, b: Part, known: ReadonlyMap<string, string>): number {
  let out = a.node.type === b.node.type ? 1 : 0.4;
  // A name is a promise: the same one counts most, and two different ones count against.
  if (a.name && b.name) out += 5 * likeness(a.name, b.name) - 2;
  if (a.words && b.words) out += 2 * likeness(a.words, b.words);
  if (a.shows && a.shows === b.shows) out += 1.5;
  const parent = known.get(a.node.parentId ?? "");
  if (parent !== undefined) out += parent === b.node.parentId ? 1 : -0.5;
  return out + 0.5 * (1 - Math.abs(a.at - b.at));
}

/**
 * The pairing of rows with columns that has the greatest total (Kuhn and Munkres' method, in the
 * form with shortest augmenting paths). Needs at least as many columns as rows.
 */
export function assign(weights: readonly (readonly number[])[]): number[] {
  const rows = weights.length;
  const columns = weights[0]?.length ?? 0;
  const u = new Array<number>(rows + 1).fill(0);
  const v = new Array<number>(columns + 1).fill(0);
  const rowOf = new Array<number>(columns + 1).fill(0);
  const way = new Array<number>(columns + 1).fill(0);
  for (let row = 1; row <= rows; row++) {
    rowOf[0] = row;
    let column = 0;
    const least = new Array<number>(columns + 1).fill(Number.POSITIVE_INFINITY);
    const used = new Array<boolean>(columns + 1).fill(false);
    do {
      used[column] = true;
      const from = rowOf[column] as number;
      let delta = Number.POSITIVE_INFINITY;
      let next = 0;
      for (let j = 1; j <= columns; j++) {
        if (used[j]) continue;
        const cost =
          -((weights[from - 1] as number[])[j - 1] as number) -
          (u[from] as number) -
          (v[j] as number);
        if (cost < (least[j] as number)) {
          least[j] = cost;
          way[j] = column;
        }
        if ((least[j] as number) < delta) {
          delta = least[j] as number;
          next = j;
        }
      }
      for (let j = 0; j <= columns; j++) {
        if (used[j]) {
          u[rowOf[j] as number] = (u[rowOf[j] as number] as number) + delta;
          v[j] = (v[j] as number) - delta;
        } else least[j] = (least[j] as number) - delta;
      }
      column = next;
    } while (rowOf[column] !== 0);
    while (column !== 0) {
      const before = way[column] as number;
      rowOf[column] = rowOf[before] as number;
      column = before;
    }
  }
  const out = new Array<number>(rows).fill(-1);
  for (let j = 1; j <= columns; j++) if (rowOf[j]) out[(rowOf[j] as number) - 1] = j - 1;
  return out;
}

function bestFirst(weights: number[][]): number[] {
  const pairs = weights.flatMap((row, i) => row.map((w, j) => [w, i, j] as const));
  pairs.sort((a, b) => b[0] - a[0]);
  const out = new Array<number>(weights.length).fill(-1);
  const taken = new Set<number>();
  for (const [, i, j] of pairs) {
    if (out[i] !== -1 || taken.has(j)) continue;
    out[i] = j;
    taken.add(j);
  }
  return out;
}

const invert = (pairs: ReadonlyMap<string, string>) =>
  new Map([...pairs].map(([a, b]) => [b, a] as const));

/** Pairs what `known` leaves open. `least` is the evidence a pair needs to count as the same part. */
export function matchTrees(
  from: readonly RuneNode[],
  to: readonly RuneNode[],
  known: ReadonlyMap<string, string>,
  least: number,
): Map<string, string> {
  // Equal pairs are settled by order, so always in the same direction: a change of variant and
  // back must lead to the same part.
  if ((from[0]?.id ?? "") > (to[0]?.id ?? "")) {
    return invert(matchTrees(to, from, invert(known), least));
  }
  const taken = new Set(known.values());
  const old = describe(from).filter((p) => !known.has(p.node.id));
  const next = describe(to).filter((p) => !taken.has(p.node.id));
  let out = new Map(known);
  if (old.length === 0 || next.length === 0) return out;
  // The second round also knows which parents belong together.
  for (let round = 0; round < 2; round++) {
    const found = new Map(known);
    for (const kind of new Set(old.map((p) => kindOf(p.node)))) {
      let rows = old.filter((p) => kindOf(p.node) === kind);
      let columns = next.filter((p) => kindOf(p.node) === kind);
      if (columns.length === 0) continue;
      const turned = rows.length > columns.length;
      const weights = rows.map((a) => columns.map((b) => score(a, b, out)));
      const table = turned
        ? columns.map((_, j) => weights.map((row) => row[j] as number))
        : weights;
      if (turned) [rows, columns] = [columns, rows];
      const chosen = columns.length > EXACT_LIMIT ? bestFirst(table) : assign(table);
      chosen.forEach((j, i) => {
        if (j < 0 || (table[i]?.[j] as number) < least) return;
        const [a, b] = [rows[i] as Part, columns[j] as Part];
        if (turned) found.set(b.node.id, a.node.id);
        else found.set(a.node.id, b.node.id);
      });
    }
    out = found;
  }
  return out;
}
