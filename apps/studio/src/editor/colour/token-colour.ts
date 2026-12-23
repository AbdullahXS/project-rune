/** Changing a design-system colour for everything that uses it. */
import type { Operation, RuneDocument, VisualDNA } from "@rune/document";
import { forEachTokenRef } from "@rune/document";
import { hexOf, nearestPassing, parseAny } from "./maths.ts";

/** Letters that sit on a colour, by the roles of the design system. */
const LETTERS: Record<string, readonly string[]> = {
  accent: ["on-accent"],
  bg: ["text", "muted"],
};

const token = (dna: VisualDNA, key: string, value: string): Operation => ({
  type: "token.upsert",
  params: { group: "color", key, value: { ...dna.color[key], value } },
});

/**
 * Operations that set the colour. With `readable`, the letters that belong on it follow, starting
 * from how they were in `before`, so dragging back and forth never wears them out.
 */
export function recolourToken(
  dna: VisualDNA,
  before: VisualDNA,
  key: string,
  hex: string,
  readable: boolean,
): Operation[] {
  const ops = [token(dna, key, hex)];
  const ground = parseAny(hex);
  if (!readable || !ground || ground.a < 1) return ops;
  for (const role of LETTERS[dna.color[key]?.role ?? ""] ?? []) {
    for (const [name, was] of Object.entries(before.color)) {
      const letters = was.role === role ? parseAny(was.value) : null;
      if (!letters || name === key || !dna.color[name]) continue;
      const made = nearestPassing(letters, { role: "text", behind: [ground], need: 4.5 });
      const next = made && made !== letters ? hexOf(made) : was.value;
      if (next !== dna.color[name].value) ops.push(token(dna, name, next));
    }
  }
  return ops;
}

/** Elements that use a colour of the design system, in document order. */
export function usersOf(doc: RuneDocument, path: string): { nodes: string[]; count: number } {
  const nodes = new Set<string>();
  let others = 0;
  forEachTokenRef(doc, (ref, where) => {
    if (ref.token !== path) return;
    if (where.kind === "node") nodes.add(where.nodeId);
    else others++;
  });
  return { nodes: [...nodes], count: nodes.size + others };
}
