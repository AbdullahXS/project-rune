/** What taking in a file of design tokens changes: rows to look at, and the operations. */
import {
  createId,
  type ModeGroup,
  type Operation,
  type RuneDocument,
  type TokenGroup,
  variedTokens,
} from "@rune/document";
import { type ReadFiles, sameValue, tokenChanges } from "./read-tokens.ts";

export interface ImportRow {
  /** Such as `color.accent`. */
  where: string;
  /** The mode it is for; without one it is the design system itself. */
  mode?: string;
  before?: unknown;
  after: unknown;
}
export interface ImportPlan {
  rows: ImportRow[];
  ops: Operation[];
  left: { from: string; why: string }[];
}

const op = (type: string, params: unknown) => ({ type, params }) as Operation;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function importPlan(doc: RuneDocument, read: ReadFiles): ImportPlan {
  const left = [...read.left];
  const rows: ImportRow[] = [];
  // Text styles name typefaces, so these have to be there first.
  const changes = tokenChanges(doc.dna, read.tokens).sort(
    (a, b) => Number(b.group === "font") - Number(a.group === "font"),
  );
  const ops = changes.map(({ group, key, value }) => op("token.upsert", { group, key, value }));
  for (const c of changes) {
    rows.push({ where: `${c.group}.${c.key}`, before: c.before, after: c.value });
  }

  const groups = Object.values(doc.modeGroups ?? {});
  /** Which group of modes a token varies in already. */
  const variesIn = new Map<string, string>(
    groups.flatMap((g) => variedTokens(g).map(([group, key]) => [`${group}.${key}`, g.id])),
  );
  for (const theirs of read.modes) {
    const [first, ...others] = theirs.modes;
    if (!first) continue;
    const ours: ModeGroup | undefined = groups.find((g) => sameName(g.name, theirs.name));
    if (ours && !sameName(ours.modes[0]!.name, first.name)) {
      left.push({
        from: theirs.name,
        why: `it starts from ${first.name}, and here from ${ours.modes[0]!.name}`,
      });
      continue;
    }
    const groupId = ours?.id ?? createId("g");
    const ids = others.map((mode) => {
      const there = ours?.modes.find((m, i) => i > 0 && sameName(m.name, mode.name));
      return { mode, there, id: there?.id ?? createId("i") };
    });
    if (!ours) {
      const modes = [
        { id: createId("i"), name: first.name },
        ...ids.map(({ id, mode }) => ({ id, name: mode.name })),
      ];
      ops.push(op("modeGroup.add", { groupId, name: theirs.name, modes }));
      rows.push({ where: theirs.name, after: modes.map((m) => m.name).join(", ") });
    }
    for (const { mode, there, id } of ids) {
      if (ours && !there) {
        ops.push(op("mode.add", { groupId, modeId: id, name: mode.name }));
        rows.push({ where: theirs.name, after: mode.name });
      }
      const wanted = new Map(mode.values.map((v) => [`${v.group}.${v.key}`, v.value]));
      const valueHere = (group: TokenGroup, key: string): unknown =>
        (there?.values[group] as Record<string, unknown> | undefined)?.[key];
      for (const { group, key } of read.tokens) {
        const where = `${group}.${key}`;
        const [before, after] = [valueHere(group, key), wanted.get(where)];
        if (sameValue(before, after)) continue;
        const elsewhere = variesIn.get(where);
        if (after !== undefined && elsewhere !== undefined && elsewhere !== groupId) {
          left.push({ from: `${where} in ${mode.name}`, why: "it varies in another group here" });
          continue;
        }
        ops.push(op("mode.setValue", { groupId, modeId: id, group, key, value: after ?? null }));
        rows.push({ where, mode: mode.name, before, after });
      }
    }
  }
  return { rows, ops, left };
}
