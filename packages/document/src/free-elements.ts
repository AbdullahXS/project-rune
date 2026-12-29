type Entries = Record<string, unknown>;
const entriesOf = (value: unknown): Entries =>
  typeof value === "object" && value !== null ? (value as Entries) : {};
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/**
 * Release candidates of 0.4.0 let elements into forms, tables, lists of contents and boxes that a
 * table runs on into, where nothing shows them and nothing may be. They come out, to directly after
 * what they were put into, so that the project opens. Gets any stored value; checks come after it.
 */
export function freeElements(doc: Entries): void {
  const nodes = entriesOf(doc.nodes);
  const nodeOf = (id: unknown) =>
    typeof id === "string" && Object.hasOwn(nodes, id) ? entriesOf(nodes[id]) : null;
  const linked = new Set(
    Object.values(entriesOf(doc.flows)).flatMap((flow) => listOf(entriesOf(flow).boxes)),
  );
  for (const [id, value] of Object.entries(nodes)) {
    const box = entriesOf(value);
    const { form, table, contents } = entriesOf(box.props);
    const inside = listOf(box.children);
    if (box.type !== "frame" || inside.length === 0) continue;
    if (!form && !table && !contents && !linked.has(id)) continue;
    const around = nodeOf(box.parentId);
    const siblings = listOf(around?.children);
    const at = siblings.indexOf(id);
    if (!around || at < 0) continue;
    around.children = siblings.toSpliced(at + 1, 0, ...inside);
    box.children = [];
    for (const child of inside) {
      const node = nodeOf(child);
      if (node) node.parentId = box.parentId;
    }
  }
}
