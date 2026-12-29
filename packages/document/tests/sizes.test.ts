import { describe, expect, it } from "vitest";
import {
  commit,
  createDocument,
  createHistory,
  createId,
  createTable,
  loadDocument,
  type Operation,
  type RuneDocument,
  record,
  sizeExceptions,
  sizeSet,
  undo,
  validateDocument,
} from "../src/index.ts";

function ok(doc: RuneDocument, ...ops: Operation[]): RuneDocument {
  const result = commit(doc, ops, { actor: "user", ids: createId });
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
}

/** A 1000 × 1000 master: a full-bleed board with a pinned logo box and a free headline. */
function master() {
  let doc = createDocument({ name: "Campaign", kind: "graphic" });
  const page = doc.pages[doc.pageOrder[0]!]!;
  doc = ok(
    doc,
    { type: "page.update", params: { pageId: page.id, artboard: { width: 1000, height: 1000 } } },
    {
      type: "node.insert",
      params: {
        parentId: page.rootId,
        node: {
          id: "n_board1",
          type: "section",
          style: { base: { position: "relative", width: 1000, height: 1000 } },
          children: [
            {
              id: "n_head01",
              type: "heading",
              props: { text: "Sale", level: 1 },
              style: {
                base: {
                  position: "absolute",
                  left: 100,
                  top: 100,
                  width: 800,
                  height: 100,
                  fontSize: 80,
                },
              },
            },
            {
              id: "n_logo01",
              type: "frame",
              style: {
                base: {
                  position: "absolute",
                  left: 900,
                  top: 900,
                  width: 80,
                  height: 80,
                  pin: { x: "end", y: "end", parentWidth: 1000, parentHeight: 1000 },
                },
              },
            },
          ],
        },
      },
    },
  );
  return { doc, masterId: page.id };
}

const add = (masterId: string, pageId: string, width: number, height: number): Operation => ({
  type: "sizes.add",
  params: {
    pageId: masterId,
    newPageId: pageId,
    name: `${width}x${height}`,
    slug: pageId.replace("_", "-"),
    artboard: { width, height },
  },
});

const copyOf = (doc: RuneDocument, pageId: string, id: string) =>
  doc.nodes[doc.pages[pageId]!.size!.links[id]!]!;

function set() {
  const { doc, masterId } = master();
  return { doc: ok(doc, add(masterId, "p_half01", 500, 500)), masterId };
}

const style = (nodeId: string, patch: Record<string, unknown>): Operation => ({
  type: "node.updateStyle",
  params: { nodeId, target: "base", set: patch },
});
const text = (nodeId: string, value: string): Operation => ({
  type: "node.updateProps",
  params: { nodeId, props: { text: value } },
});

describe("sizes of one design", () => {
  it("makes a size from the master by its layout rules", () => {
    const { doc, masterId } = set();
    expect(validateDocument(doc).ok).toBe(true);
    expect(sizeSet(doc, "p_half01")).toEqual([masterId, "p_half01"]);
    expect(copyOf(doc, "p_half01", "n_board1").style.base).toMatchObject({
      width: 500,
      height: 500,
    });
    expect(copyOf(doc, "p_half01", "n_head01").style.base).toMatchObject({
      left: 50,
      top: 50,
      width: 400,
      height: 50,
      fontSize: 40,
    });
    // A pinned element keeps its distances; the compiler places it in the new parent.
    expect(copyOf(doc, "p_half01", "n_logo01").style.base).toMatchObject({ width: 80, left: 900 });
    expect(sizeExceptions(doc, "p_half01")).toEqual([]);
  });

  it("follows edits of the master and keeps its own exceptions", () => {
    let { doc } = set();
    const head = copyOf(doc, "p_half01", "n_head01").id;
    doc = ok(doc, text(head, "Half price"));
    expect(sizeExceptions(doc, "p_half01")).toEqual([{ nodeId: head, key: "props.text" }]);

    doc = ok(doc, text("n_head01", "Big sale"), style("n_head01", { fontSize: 60 }));
    const copy = copyOf(doc, "p_half01", "n_head01");
    expect(copy.props).toMatchObject({ text: "Half price" });
    expect(copy.style.base.fontSize).toBe(30);
    expect(sizeExceptions(doc, "p_half01")).toHaveLength(1);
  });

  it("resets one exception, or all of them", () => {
    let { doc } = set();
    const head = copyOf(doc, "p_half01", "n_head01").id;
    doc = ok(doc, text(head, "Own"), style(head, { fontSize: 22 }));
    expect(sizeExceptions(doc, "p_half01")).toHaveLength(2);
    doc = ok(doc, {
      type: "sizes.reset",
      params: { pageId: "p_half01", nodeId: head, key: "style.base.fontSize" },
    });
    expect(doc.nodes[head]!.style.base.fontSize).toBe(40);
    expect(doc.nodes[head]!.props).toMatchObject({ text: "Own" });
    doc = ok(doc, { type: "sizes.reset", params: { pageId: "p_half01" } });
    expect(doc.nodes[head]!.props).toMatchObject({ text: "Sale" });
    expect(sizeExceptions(doc, "p_half01")).toEqual([]);
  });

  it("adds, removes and leaves out elements", () => {
    let { doc } = set();
    doc = ok(doc, {
      type: "node.insert",
      params: { parentId: "n_board1", index: 0, node: { id: "n_line01", type: "divider" } },
    });
    const board = () => copyOf(doc, "p_half01", "n_board1");
    expect(board().children[0]).toBe(doc.pages.p_half01!.size!.links.n_line01);

    doc = ok(doc, {
      type: "node.delete",
      params: { nodeId: copyOf(doc, "p_half01", "n_logo01").id },
    });
    expect(sizeExceptions(doc, "p_half01")).toEqual([{ nodeId: "n_logo01", key: null }]);
    doc = ok(doc, style("n_logo01", { width: 90 }));
    expect(board().children).toHaveLength(2);
    doc = ok(doc, { type: "sizes.reset", params: { pageId: "p_half01", removed: "n_logo01" } });
    expect(board().children).toHaveLength(3);
    expect(copyOf(doc, "p_half01", "n_logo01").style.base.width).toBe(90);

    doc = ok(doc, { type: "node.delete", params: { nodeId: "n_line01" } });
    expect(board().children).toHaveLength(2);
    expect(validateDocument(doc).ok).toBe(true);
  });

  it("keeps an element added to one size only", () => {
    let { doc } = set();
    const board = copyOf(doc, "p_half01", "n_board1").id;
    doc = ok(doc, {
      type: "node.insert",
      params: { parentId: board, node: { id: "n_extra1", type: "divider" } },
    });
    doc = ok(doc, text("n_head01", "New"));
    expect(doc.nodes[board]!.children).toContain("n_extra1");
  });

  it("is one undo step, sizes included", () => {
    const { doc } = set();
    const result = commit(doc, [text("n_head01", "Changed")], { actor: "user" });
    if (!result.ok) throw new Error(result.error.message);
    const history = record(createHistory(), { ...result, label: "Edit", actor: "user", at: 0 });
    expect(copyOf(result.doc, "p_half01", "n_head01").props).toMatchObject({ text: "Changed" });
    expect(undo(history, result.doc)!.doc).toEqual(doc);
  });

  it("survives saving and opening", () => {
    let { doc } = set();
    doc = ok(doc, text(copyOf(doc, "p_half01", "n_head01").id, "Own"));
    const loaded = loadDocument(JSON.parse(JSON.stringify(doc)));
    if (!loaded.ok) throw new Error(loaded.message);
    expect(loaded.doc).toEqual(doc);
    const next = ok(loaded.doc, text("n_head01", "Later"));
    expect(copyOf(next, "p_half01", "n_head01").props).toMatchObject({ text: "Own" });
  });

  it("leaves sizes standing on their own when the master is deleted or they are detached", () => {
    const { doc, masterId } = set();
    const gone = ok(doc, { type: "page.delete", params: { pageId: masterId } });
    expect(gone.pages.p_half01!.size).toBeUndefined();
    expect(validateDocument(gone).ok).toBe(true);
    let free = ok(doc, { type: "sizes.detach", params: { pageId: "p_half01" } });
    const head = doc.pages.p_half01!.size!.links.n_head01!;
    free = ok(free, text("n_head01", "Elsewhere"));
    expect(free.nodes[head]!.props).toMatchObject({ text: "Sale" });
  });

  it("only takes pages with a fixed size", () => {
    const doc = createDocument({ name: "Web" });
    const result = commit(doc, [add(doc.pageOrder[0]!, "p_x00001", 100, 100)], { actor: "user" });
    expect(result.ok).toBe(false);
  });
});

/** A master with a group of two, and one other size of it. */
function grouped() {
  const start = master();
  let doc = ok(start.doc, {
    type: "node.insert",
    params: {
      parentId: "n_board1",
      node: {
        id: "n_group1",
        type: "frame",
        style: { base: { position: "absolute", left: 200, top: 400, width: 400, height: 200 } },
        children: ["n_textaa", "n_textbb"].map((id) => ({
          id,
          type: "text" as const,
          props: { text: id },
          style: { base: { position: "absolute" as const, left: 10, top: 10 } },
        })),
      },
    },
  });
  doc = ok(doc, {
    type: "sizes.add",
    params: {
      pageId: start.masterId,
      newPageId: "p_story1",
      name: "Story",
      slug: "story",
      artboard: { width: 500, height: 1000 },
    },
  });
  const links = () => doc.pages.p_story1!.size!.links;
  return { doc, links: links() };
}
const ungroup = (group: string, board: string, children: string[]): Operation[] => [
  ...children.map((nodeId) => ({
    type: "node.move" as const,
    params: { nodeId, parentId: board },
  })),
  { type: "node.delete", params: { nodeId: group } },
];

describe("ungrouping", () => {
  it("in one size keeps what was in the group there", () => {
    const { doc, links } = grouped();
    const [a, b] = [links.n_textaa!, links.n_textbb!];
    let next = ok(doc, ...ungroup(links.n_group1!, links.n_board1!, [a, b]));
    expect(next.nodes[a]?.parentId).toBe(links.n_board1);
    expect(next.nodes[b]?.parentId).toBe(links.n_board1);
    expect(next.nodes[links.n_group1!]).toBeUndefined();
    // They still follow the master's words, and the master still has its group.
    next = ok(next, {
      type: "node.updateProps",
      params: { nodeId: "n_textaa", props: { text: "New" } },
    });
    expect(next.nodes[a]?.props).toMatchObject({ text: "New" });
    expect(next.nodes.n_group1?.children).toEqual(["n_textaa", "n_textbb"]);
    expect(validateDocument(next).ok).toBe(true);
  });

  it("in the master keeps the other sizes' elements and exceptions", () => {
    const { doc, links } = grouped();
    const a = links.n_textaa!;
    let next = ok(doc, {
      type: "node.updateProps",
      params: { nodeId: a, props: { text: "Only here" } },
    });
    next = ok(next, ...ungroup("n_group1", "n_board1", ["n_textaa", "n_textbb"]));
    expect(next.pages.p_story1!.size!.links.n_textaa).toBe(a);
    expect(next.nodes[a]?.props).toMatchObject({ text: "Only here" });
    expect(next.nodes[a]?.parentId).toBe(links.n_board1);
    expect(next.nodes[links.n_group1!]).toBeUndefined();
    expect(sizeExceptions(next, "p_story1")).toEqual([{ nodeId: a, key: "props.text" }]);
    expect(validateDocument(next).ok).toBe(true);
  });
});

it("only a person resets rules a size was given itself", () => {
  const { doc, links } = grouped();
  const nodeId = links.n_textaa!;
  const next = ok(doc, { type: "node.setRules", params: { nodeId, rules: { lines: 1 } } });
  const reset = (actor: "user" | "ai", params: object) =>
    commit(next, [{ type: "sizes.reset", params: { pageId: "p_story1", ...params } }], {
      actor,
      ids: createId,
    }).ok;
  expect(reset("ai", {})).toBe(false);
  expect(reset("ai", { nodeId })).toBe(false);
  expect(reset("ai", { nodeId, key: "rules" })).toBe(false);
  expect(reset("user", { nodeId, key: "rules" })).toBe(true);
});

describe("a derived size", () => {
  const frame = (id: string, base: Record<string, unknown>, more: object = {}): Operation => ({
    type: "node.insert",
    params: { parentId: "n_board1", node: { id, type: "frame", style: { base }, ...more } },
  });
  const reopens = (doc: RuneDocument) => {
    const checked = validateDocument(doc);
    expect(checked.ok ? [] : checked.issues).toEqual([]);
  };

  it("keeps values within what a project can hold", () => {
    const { doc: start, masterId } = master();
    let doc = ok(
      start,
      frame("n_thick1", { borderWidth: 48, borderTopWidth: 60, width: 5000, gap: 5000 }),
      style("n_head01", { fontSize: 300 }),
      { type: "node.setRules", params: { nodeId: "n_head01", rules: { size: { max: 1000 } } } },
    );
    doc = ok(doc, add(masterId, "p_poster", 3000, 4000));
    expect(copyOf(doc, "p_poster", "n_thick1").style.base).toMatchObject({
      borderWidth: 64,
      borderTopWidth: 64,
      width: 10000,
      gap: 10000,
    });
    expect(copyOf(doc, "p_poster", "n_head01").style.base.fontSize).toBe(400);
    reopens(doc);

    const low: Operation = {
      type: "node.setRules",
      params: { nodeId: "n_head01", rules: { size: { min: 1 } } },
    };
    doc = ok(start, low, style("n_head01", { fontSize: 20 }), add(masterId, "p_tiny01", 50, 50));
    expect(copyOf(doc, "p_tiny01", "n_head01").style.base.fontSize).toBe(6);
    reopens(doc);
  });

  it("keeps thin lines and borders visible", () => {
    const { doc: start, masterId } = master();
    const doc = ok(
      start,
      frame("n_line01", { width: 400, height: 3, backgroundColor: "#000000" }),
      frame("n_box001", { width: 400, height: 90, borderWidth: 2, borderTopWidth: 0.5, gap: 0 }),
      add(masterId, "p_ad0001", 728, 90),
    );
    expect(copyOf(doc, "p_ad0001", "n_line01").style.base.height).toBe(1);
    expect(copyOf(doc, "p_ad0001", "n_box001").style.base).toMatchObject({
      borderWidth: 1,
      borderTopWidth: 0.5,
      gap: 0,
    });
  });

  it("is refused, by name, when it could not be opened again", () => {
    const { doc: start } = set();
    let doc = ok(start, frame("n_empty1", { width: 100, height: 100 }));
    const inside = copyOf(doc, "p_half01", "n_empty1").id;
    doc = ok(doc, {
      type: "node.insert",
      params: { parentId: inside, node: { id: "n_extra1", type: "text", props: { text: "Own" } } },
    });
    const form = { fields: [{ id: "fa", label: "Name", kind: "text" }], button: "Send" };
    const asForm: Operation = {
      type: "node.updateProps",
      params: { nodeId: "n_empty1", props: { form: { ...form, thanks: "Thank you" } } },
    };
    const refused = (op: Operation) => {
      const result = commit(doc, [op], { actor: "user" });
      return result.ok ? null : result.error.message;
    };
    expect(refused(asForm)).toBe("500x500: A form holds nothing but its own fields");

    // A link target of the size itself, and the same one from the master.
    const anchor = (nodeId: string): Operation => ({
      type: "node.setAnchor",
      params: { nodeId, anchor: "price" },
    });
    doc = ok(doc, anchor(copyOf(doc, "p_half01", "n_logo01").id));
    expect(refused(anchor("n_empty1"))).toContain('500x500: Anchor "price"');
    expect(refused(anchor("n_logo01"))).toBeNull();
  });

  it("does not lose elements that the master and the size put into each other", () => {
    const { doc: start } = set();
    let doc = ok(start, frame("n_framea", { width: 90 }), frame("n_frameb", { width: 90 }));
    const [a, b] = ["n_framea", "n_frameb"].map((id) => copyOf(doc, "p_half01", id).id);
    doc = ok(doc, { type: "node.move", params: { nodeId: b, parentId: a } });
    doc = ok(doc, { type: "node.move", params: { nodeId: "n_framea", parentId: "n_frameb" } });
    expect(doc.nodes[b!]!.parentId).toBe(a);
    reopens(doc);
  });

  it("takes a box out of its linked table when the master puts something into it", () => {
    const { doc: start } = set();
    let doc = ok(start, frame("n_framea", { width: 90 }), frame("n_frameb", { width: 90 }));
    const [a, b] = ["n_framea", "n_frameb"].map((id) => copyOf(doc, "p_half01", id).id);
    doc = ok(
      doc,
      { type: "table.set", params: { nodeId: a, table: createTable([["A"], ["B"]], doc.dna) } },
      { type: "flow.link", params: { fromId: a, toId: b } },
    );
    doc = ok(doc, {
      type: "node.insert",
      params: { parentId: "n_frameb", node: { type: "text", props: { text: "Inside" } } },
    });
    expect(doc.flows).toBeUndefined();
    reopens(doc);
  });
});

describe("an element placed by hand in one size", () => {
  const place = (left: number, top: number) => ({ position: "absolute" as const, left, top });
  /** Where an element stands on its page. */
  const spot = (doc: RuneDocument, id: string) => {
    let [x, y] = [0, 0];
    for (let n = doc.nodes[id]; n; n = doc.nodes[n.parentId ?? ""]) {
      x += Number(n.style.base.left ?? 0);
      y += Number(n.style.base.top ?? 0);
    }
    return [x, y];
  };
  const groupOps: Operation[] = [
    {
      type: "node.insert",
      params: {
        parentId: "n_board1",
        node: {
          id: "n_group2",
          type: "frame",
          style: { base: { ...place(300, 300), width: 400, height: 300 } },
        },
      },
    },
    { type: "node.move", params: { nodeId: "n_head01", parentId: "n_group2" } },
    style("n_head01", place(0, 0)),
  ];

  it("stays there when the master groups and ungroups it", () => {
    let { doc } = set();
    const head = copyOf(doc, "p_half01", "n_head01").id;
    doc = ok(doc, style(head, place(350, 440)));
    doc = ok(doc, ...groupOps);
    expect(doc.nodes[head]!.parentId).toBe(copyOf(doc, "p_half01", "n_group2").id);
    expect(spot(doc, head)).toEqual([350, 440]);

    doc = ok(doc, style(head, place(20, 30)));
    const at = spot(doc, head);
    doc = ok(doc, ...ungroup("n_group2", "n_board1", ["n_head01"]));
    expect(doc.nodes[head]!.parentId).toBe(copyOf(doc, "p_half01", "n_board1").id);
    expect(spot(doc, head)).toEqual(at);
  });

  it("stays there when its group was placed by hand and the master ungroups it", () => {
    let { doc } = set();
    doc = ok(doc, ...groupOps);
    const head = copyOf(doc, "p_half01", "n_head01").id;
    doc = ok(doc, style(copyOf(doc, "p_half01", "n_group2").id, place(10, 400)));
    expect(spot(doc, head)).toEqual([10, 400]);
    doc = ok(doc, ...ungroup("n_group2", "n_board1", ["n_head01"]));
    expect(spot(doc, head)).toEqual([10, 400]);
  });

  it("stays there when it becomes a component, or stops being one", () => {
    let { doc } = set();
    doc = ok(doc, style(copyOf(doc, "p_half01", "n_head01").id, place(350, 440)));
    doc = ok(doc, {
      type: "component.create",
      params: { nodeId: "n_head01", name: "Headline", instanceId: "n_inst01" },
    });
    expect(copyOf(doc, "p_half01", "n_inst01").style.base).toMatchObject(place(350, 440));
    // It is still an exception: the master moves without it.
    doc = ok(doc, style("n_inst01", { left: 10 }));
    expect(copyOf(doc, "p_half01", "n_inst01").style.base).toMatchObject(place(350, 440));
    doc = ok(doc, {
      type: "component.detach",
      params: { instanceId: "n_inst01", newId: "n_copy01" },
    });
    expect(copyOf(doc, "p_half01", "n_copy01").style.base).toMatchObject(place(350, 440));
    expect(validateDocument(doc).ok).toBe(true);
  });
});
