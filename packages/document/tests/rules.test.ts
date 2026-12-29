import { describe, expect, it } from "vitest";
import {
  commit,
  createDocument,
  createId,
  loadDocument,
  type NodeRules,
  type Operation,
  type RuneDocument,
} from "../src/index.ts";

function ok(doc: RuneDocument, ...ops: Operation[]): RuneDocument {
  const result = commit(doc, ops, { actor: "user", ids: createId });
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
}

const rules: NodeRules = {
  size: { min: 24, max: 40 },
  lines: 3,
  colors: ["#101217", { token: "color.accent" }],
  note: "Brand guide",
};

/** Stands for a measured wrap: anything longer than a word takes five lines. */
const longer = (doc: RuneDocument, id: string) =>
  ((doc.nodes[id]!.props as { text?: string }).text?.length ?? 0) > 6 ? 5 : 1;

function start() {
  const doc = createDocument({ name: "Rules", kind: "graphic" });
  const { rootId } = doc.pages[doc.pageOrder[0]!]!;
  return ok(
    doc,
    {
      type: "node.insert",
      params: {
        parentId: rootId,
        node: {
          id: "n_box001",
          type: "section",
          children: [
            {
              id: "n_text01",
              type: "text",
              props: { text: "Hello" },
              style: { base: { fontSize: 30 } },
            },
          ],
        },
      },
    },
    { type: "node.setRules", params: { nodeId: "n_text01", rules } },
  );
}

const style = (nodeId: string, set: Record<string, unknown>): Operation => ({
  type: "node.updateStyle",
  params: { nodeId, target: "base", set },
});
const text = (value: string): Operation => ({
  type: "node.updateProps",
  params: { nodeId: "n_text01", props: { text: value } },
});

function refused(doc: RuneDocument, ops: Operation[], actor: "user" | "ai" | "system" = "user") {
  const result = commit(doc, ops, { actor });
  if (result.ok) throw new Error("Expected a refusal");
  return result.error;
}

describe("rules on objects", () => {
  it("allows changes inside the ranges and refuses the rest with the reason", () => {
    const doc = start();
    ok(doc, style("n_text01", { fontSize: 24, color: "#101217" }), text("a\nb\nc"));
    expect(refused(doc, [style("n_text01", { fontSize: 41 })])).toMatchObject({
      code: "RULE",
      message: "“Hello”: type size 41 px is not allowed, only 24–40 px. (Brand guide)",
    });
    expect(refused(doc, [text("a\nb\nc\nd")]).message).toContain("4 lines, at most 3");
    expect(refused(doc, [style("n_text01", { color: "#FF0000" })]).message).toContain("#FF0000");
    expect(refused(doc, [style("n_text01", { backgroundColor: "#00FF00" })]).code).toBe("RULE");
  });

  it("refuses the whole transaction, so nothing changes", () => {
    const doc = start();
    const result = commit(doc, [text("fine"), style("n_text01", { fontSize: 10 })], {
      actor: "user",
    });
    expect(result.ok).toBe(false);
  });

  it("cannot be bypassed by another route", () => {
    const doc = start();
    // Sizes of another screen, a state, formatted ranges, a changed token, an inherited colour.
    for (const op of [
      {
        type: "node.updateStyle",
        params: { nodeId: "n_text01", target: "mobile", set: { fontSize: 12 } },
      },
      {
        type: "node.updateStyle",
        params: { nodeId: "n_text01", target: "hover", set: { fontSize: 90 } },
      },
      text("Hello"),
    ].slice(0, 2)) {
      expect(refused(doc, [op]).code).toBe("RULE");
    }
    const runs = {
      type: "node.updateProps",
      params: { nodeId: "n_text01", props: { runs: [{ start: 0, end: 2, scale: 2 }] } },
    };
    expect(refused(doc, [runs]).code).toBe("RULE");
    const inherited = ok(doc, {
      type: "node.updateStyle",
      params: { nodeId: "n_text01", target: "base", unset: ["color"] },
    });
    expect(refused(inherited, [style("n_box001", { color: "#FF0000" })]).code).toBe("RULE");
    const token = {
      type: "token.upsert",
      params: { group: "color", key: "text", value: { value: "#FF0000", role: "text" } },
    };
    expect(refused(doc, [token]).code).toBe("RULE");
  });

  it("measures wrapped lines when it is told how", () => {
    const doc = start();
    const result = commit(doc, [text("one long line")], { actor: "user", countLines: longer });
    expect(result.ok).toBe(false);
  });

  it("does not block unrelated work on something that already broke a rule", () => {
    const doc = start();
    const countLines = () => 5;
    expect(commit(doc, [style("n_box001", { gap: 4 })], { actor: "user", countLines }).ok).toBe(
      true,
    );
  });

  it("can be removed by the person only", () => {
    const doc = start();
    const off = { type: "node.setRules", params: { nodeId: "n_text01", rules: null } };
    expect(refused(doc, [off], "ai").code).toBe("FORBIDDEN");
    expect(refused(doc, [off], "system").code).toBe("FORBIDDEN");
    expect(refused(doc, [{ type: "node.delete", params: { nodeId: "n_text01" } }], "ai").code).toBe(
      "RULE",
    );
    ok(ok(doc, off), style("n_text01", { fontSize: 90 }));
  });

  it("is not set on something that already breaks it", () => {
    const doc = start();
    const tight = {
      type: "node.setRules",
      params: { nodeId: "n_text01", rules: { size: { max: 20 } } },
    };
    expect(refused(doc, [tight]).code).toBe("RULE");
  });

  it("travels with copies and survives saving", () => {
    const doc = ok(start(), {
      type: "node.duplicate",
      params: { nodeId: "n_text01", newId: "n_copy01" },
    });
    expect(doc.nodes.n_copy01!.rules).toEqual(rules);
    const loaded = loadDocument(JSON.parse(JSON.stringify(doc)));
    if (!loaded.ok) throw new Error(loaded.message);
    expect(refused(loaded.doc, [style("n_copy01", { fontSize: 99 })]).code).toBe("RULE");
  });

  it("holds in every size of a design", () => {
    let doc = start();
    const page = doc.pageOrder[0]!;
    doc = ok(
      doc,
      { type: "page.update", params: { pageId: page, artboard: { width: 1000, height: 1000 } } },
      {
        type: "sizes.add",
        params: {
          pageId: page,
          newPageId: "p_small1",
          name: "Small",
          slug: "small",
          artboard: { width: 250, height: 250 },
        },
      },
    );
    const copy = doc.pages.p_small1!.size!.links.n_text01!;
    // The derived size stays inside the range instead of shrinking past it.
    expect(doc.nodes[copy]!.style.base.fontSize).toBe(24);
    expect(refused(doc, [style(copy, { fontSize: 8 })]).message).toContain("in Small");
  });
});

describe("rules on an element inside a component", () => {
  function component() {
    let doc = ok(start(), {
      type: "node.setRules",
      params: { nodeId: "n_text01", rules: { lines: 1, colors: ["#101217"] } },
    });
    doc = ok(
      doc,
      {
        type: "node.insert",
        params: { parentId: "n_box001", node: { id: "n_card01", type: "frame" } },
      },
      { type: "node.move", params: { nodeId: "n_text01", parentId: "n_card01" } },
      {
        type: "component.create",
        params: {
          nodeId: "n_card01",
          name: "Card",
          componentId: "c_card01",
          instanceId: "n_inst01",
        },
      },
    );
    // The card inside a second component, to change it from one level further out.
    return ok(
      doc,
      {
        type: "node.insert",
        params: {
          parentId: "n_box001",
          node: {
            id: "n_outer1",
            type: "frame",
            children: [{ id: "n_inner1", type: "instance", props: { componentId: "c_card01" } }],
          },
        },
      },
      {
        type: "component.create",
        params: { nodeId: "n_outer1", name: "Outer", instanceId: "n_inst02" },
      },
    );
  }
  const change = (nodeId: string, overrides: Record<string, unknown>): Operation => ({
    type: "node.updateProps",
    params: { nodeId, props: { overrides } },
  });

  it("hold for the text of its instances, whoever enters it", () => {
    const doc = component();
    ok(doc, change("n_inst01", { n_text01: { text: "Fine" } }));
    for (const actor of ["user", "ai"] as const) {
      const long = change("n_inst01", { n_text01: { text: "a\nb\nc" } });
      expect(refused(doc, [long], actor)).toMatchObject({
        code: "RULE",
        message: "“a”: 3 lines, at most 1 allowed.",
      });
    }
    const nested = change("n_inst02", { n_inner1: { parts: { n_text01: { text: "a\nb" } } } });
    expect(refused(doc, [nested]).message).toContain("2 lines, at most 1");
  });

  it("are not set on a component when one of its instances breaks them", () => {
    let doc = ok(component(), {
      type: "node.setRules",
      params: { nodeId: "n_text01", rules: null },
    });
    doc = ok(doc, change("n_inst01", { n_text01: { text: "a\nb" } }));
    const set = { type: "node.setRules", params: { nodeId: "n_text01", rules: { lines: 1 } } };
    expect(refused(doc, [set]).code).toBe("RULE");
  });

  it("hold for the text a page gives an element of its parent page", () => {
    let doc = start();
    const parent = doc.pageOrder[0]!;
    doc = ok(
      doc,
      { type: "page.add", params: { pageId: "p_child1", name: "Child", slug: "child" } },
      { type: "page.layout", params: { pageId: parent, role: "parent" } },
      { type: "page.layout", params: { pageId: "p_child1", parent } },
    );
    const op = (value: string): Operation => ({
      type: "page.override",
      params: { pageId: "p_child1", nodeId: "n_text01", set: { text: value } },
    });
    ok(doc, op("Fine"));
    expect(refused(doc, [op("a\nb\nc\nd")]).message).toContain("4 lines, at most 3");
  });
});
