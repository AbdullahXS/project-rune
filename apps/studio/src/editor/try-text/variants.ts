/** The same design with other words in it, made as a copy: the project itself is never touched. */
import { compose } from "@rune/compiler";
import { commit, type Operation, type RuneDocument } from "@rune/document";
import type { LayoutFinding } from "../layout-check/measure.ts";

export interface TextSlot {
  nodeId: string;
  key: "text" | "label";
  value: string;
  /** The longest the element can hold. */
  most: number;
}

const HOLDS: Record<string, { key: TextSlot["key"]; most: number }> = {
  text: { key: "text", most: 100_000 },
  heading: { key: "text", most: 500 },
  link: { key: "text", most: 500 },
  button: { key: "label", most: 200 },
};

/** The words shown on a page, in the order of the layers. Words inside components are not listed. */
export function textSlots(doc: RuneDocument, pageId: string): TextSlot[] {
  const out: TextSlot[] = [];
  const visit = (id: string) => {
    const node = doc.nodes[id];
    if (!node || node.hidden || node.style.base.display === "none") return;
    const holds = HOLDS[node.type];
    const value = holds && (node.props as Record<string, unknown>)[holds.key];
    if (holds && typeof value === "string" && value.trim()) {
      out.push({ nodeId: id, value, ...holds });
    }
    for (const child of node.children) visit(child);
  };
  const root = doc.pages[pageId]?.rootId;
  if (root) visit(root);
  return out;
}

/** About 30% longer, using only the words that are there. */
export function longer(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return text;
  const want = Math.ceil(text.length * 1.3);
  let out = text.trimEnd();
  for (let i = 0; out.length < want; i++) out += ` ${words[i % words.length]}`;
  return out;
}

/** Words joined in pairs, as languages with compound words do, to try long unbreakable words. */
export function longWords(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const words = line.split(" ").filter(Boolean);
      if (words.length === 1) return `${words[0]}${words[0]!.toLowerCase()}`;
      const out: string[] = [];
      for (let i = 0; i < words.length; i += 2) {
        out.push(words[i]! + (words[i + 1]?.toLowerCase() ?? ""));
      }
      return out.join(" ");
    })
    .join("\n");
}

/** Which column belongs to which element: by the element's name, or words written as {column}. */
export function matchColumns(
  doc: RuneDocument,
  slots: readonly TextSlot[],
  header: readonly string[],
): Record<string, number> {
  const plain = (value: string) => value.trim().toLowerCase();
  const out: Record<string, number> = {};
  for (const slot of slots) {
    const braced = /^\{\{?\s*([^{}]+?)\s*\}?\}$/.exec(slot.value.trim())?.[1];
    const names = [doc.nodes[slot.nodeId]?.name, braced].flatMap((n) => (n ? [plain(n)] : []));
    const column = header.findIndex((h) => names.includes(plain(h)));
    if (column >= 0) out[slot.nodeId] = column;
  }
  return out;
}

/** The texts of one row. An empty cell leaves the element as it is. */
export function rowTexts(
  slots: readonly TextSlot[],
  columns: Readonly<Record<string, number>>,
  row: readonly string[],
): Record<string, string> {
  return Object.fromEntries(
    slots.flatMap((slot) => {
      const column = columns[slot.nodeId];
      const value = column === undefined ? "" : (row[column] ?? "");
      return value ? [[slot.nodeId, value]] : [];
    }),
  );
}

/** The ordinary changes that put these texts in. */
export function textOps(
  slots: readonly TextSlot[],
  texts: Readonly<Record<string, string>>,
): Operation[] {
  return slots.flatMap((slot) => {
    const value = texts[slot.nodeId]?.slice(0, slot.most);
    return value === undefined || value === slot.value
      ? []
      : [
          {
            type: "node.updateProps",
            params: { nodeId: slot.nodeId, props: { [slot.key]: value } },
          },
        ];
  });
}

export function withTexts(
  doc: RuneDocument,
  slots: readonly TextSlot[],
  texts: Readonly<Record<string, string>>,
): RuneDocument {
  const ops = textOps(slots, texts);
  if (!ops.length) return doc;
  const made = commit(doc, ops, { actor: "user" });
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
}

const keyOf = (f: LayoutFinding) => `${f.kind}:${[...f.nodeIds].sort().join()}`;

/** What the new words break that the present ones do not. */
export function newProblems(
  before: readonly LayoutFinding[],
  after: readonly LayoutFinding[],
  doc: RuneDocument,
  changed: RuneDocument,
  pageId: string,
): LayoutFinding[] {
  const known = new Set(before.map(keyOf));
  const found = after.filter((f) => !known.has(keyOf(f)));
  // Text that runs out of its linked boxes leaves no trace in the layout, so it is asked for.
  const overset = compose(doc).overset;
  const here = new Set(textSlots(changed, pageId).map((s) => s.nodeId));
  for (const nodeId of compose(changed).overset) {
    if (overset.has(nodeId) || !here.has(nodeId)) continue;
    const finding: LayoutFinding = { kind: "cut", nodeIds: [nodeId], pageId };
    if (!found.some((f) => keyOf(f) === keyOf(finding))) found.push(finding);
  }
  return found;
}
