import {
  commit,
  createDocument,
  type NodeSpec,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { createFromTemplate, TEMPLATES } from "@rune/patterns";
import { describe, expect, it } from "vitest";
import { analyze, createAnalyzer, type Finding, RULES } from "../src/index.ts";

function apply(doc: RuneDocument, ops: Operation[]): RuneDocument {
  const result = commit(doc, ops, { actor: "user" });
  if (!result.ok) throw new Error(`${result.error.opType}: ${result.error.message}`);
  return result.doc;
}

function page(children: NodeSpec[]): RuneDocument {
  const doc = createDocument({ name: "Site", ids: sequentialIds() });
  const root = doc.pages[doc.pageOrder[0] as string]?.rootId as string;
  return apply(doc, [
    {
      type: "node.insert",
      params: { parentId: root, node: { id: "n_section00001", type: "section", children } },
    },
  ]);
}

const of = (findings: Finding[], rule: string) => findings.filter((f) => f.rule === rule);

/** Every offered fix must commit, and must make its finding disappear. */
function expectFixesWork(doc: RuneDocument) {
  for (const finding of analyze(doc)) {
    if (!finding.fix) continue;
    const next = apply(doc, finding.fix);
    expect(
      analyze(next).map((f) => f.id),
      finding.message,
    ).not.toContain(finding.id);
  }
}

describe("analyze", () => {
  const doc = page([
    { id: "n_h30000000001", type: "heading", props: { text: "Sub", level: 3 } },
    { id: "n_h10000000001", type: "heading", props: { text: "Title", level: 1 } },
    { id: "n_h10000000002", type: "heading", props: { text: "Again", level: 1 } },
    { id: "n_h40000000001", type: "heading", props: { text: "Deep", level: 4 } },
    {
      id: "n_faint0000001",
      type: "text",
      props: { text: "faint" },
      style: { base: { color: "#cccccc", fontSize: 10, paddingTop: 16 } },
    },
    {
      id: "n_brand0000001",
      type: "text",
      props: { text: "ok" },
      style: { base: { color: "#101217" } },
    },
    { id: "n_button000001", type: "button", props: { label: "", href: "#" } },
    { id: "n_link00000001", type: "link", props: { text: "x", href: "/missing" } },
    { id: "n_image0000001", type: "image" },
  ]);
  const findings = analyze(doc);

  it("finds the problems", () => {
    const rules = new Set(findings.map((f) => f.rule));
    for (const rule of [
      "contrast",
      "multiple-h1",
      "heading-order",
      "empty-content",
      "placeholder-link",
      "broken-link",
      "page-title",
      "page-description",
      "small-text",
      "raw-color",
      "raw-spacing",
      "empty-image",
    ]) {
      expect(rules, rule).toContain(rule);
    }
    for (const f of findings) expect(RULES).toContain(f.rule);
    expect(new Set(findings.map((f) => f.id)).size).toBe(findings.length);
    expect(findings[0]?.severity).toBe("error");
  });

  it("offers fixes that commit and resolve their finding", () => {
    expect(findings.filter((f) => f.fix).length).toBeGreaterThan(4);
    expectFixesWork(doc);
  });

  it("uses measured layout", () => {
    const measured = analyze(doc, {
      layout: {
        viewport: "mobile",
        boxes: { n_link00000001: { x: 0, y: 0, width: 12, height: 12 } },
        overflow: ["n_faint0000001", "n_elsewhere001"],
      },
    });
    expect(of(measured, "tap-target")).toHaveLength(1);
    expect(of(measured, "overflow").map((f) => f.nodeId)).toEqual(["n_faint0000001"]);
    const tap = of(measured, "tap-target")[0];
    expect(() => apply(doc, tap?.fix ?? [])).not.toThrow();
  });

  it("checks hover contrast and judges backgrounds through ancestors", () => {
    const hover = page([
      {
        type: "frame",
        style: { base: { backgroundColor: "#000000" } },
        children: [
          {
            id: "n_hover0000001",
            type: "link",
            props: { text: "x", href: "https://a.example" },
            style: { base: { color: "#ffffff" }, hover: { color: "#222222" } },
          },
        ],
      },
    ]);
    const result = of(analyze(hover), "contrast");
    expect(result.map((f) => f.id)).toEqual(["contrast:n_hover0000001:hover"]);
    expect(result[0]?.fix?.[0]?.params).toMatchObject({ target: "hover" });
    expectFixesWork(hover);
  });

  it("looks inside component instances with their overrides", () => {
    const made = apply(
      page([
        {
          id: "n_card00000001",
          type: "frame",
          children: [{ id: "n_cardtext0001", type: "text", props: { text: "Hello" } }],
        },
      ]),
      [
        {
          type: "component.create",
          params: {
            nodeId: "n_card00000001",
            name: "Card",
            componentId: "c_card00000001",
            instanceId: "n_inst00000001",
          },
        },
        {
          type: "node.updateProps",
          params: {
            nodeId: "n_inst00000001",
            props: { overrides: { n_cardtext0001: { text: "" } } },
          },
        },
      ],
    );
    expect(of(analyze(made), "empty-content").map((f) => f.nodeId)).toEqual(["n_cardtext0001"]);
  });

  it("finds no errors in the shipped templates", () => {
    for (const { id } of TEMPLATES) {
      const site = createFromTemplate(id, { name: "T", ids: sequentialIds() });
      const errors = analyze(site).filter((f) => f.severity === "error");
      expect(errors, id).toEqual([]);
    }
  });
});

describe("anchors", () => {
  const link = (id: string, href: string): NodeSpec => ({
    id,
    type: "link",
    props: { text: "go", href },
  });

  it("resolves against node.anchor and repairs only unambiguous cases", () => {
    let doc = page([
      { id: "n_heading00001", type: "heading", props: { text: "Our pricing", level: 1 } },
      { id: "n_text00000001", type: "text", props: { text: "faq" } },
      link("n_good00000001", "#answers"),
      link("n_case00000001", "#Answers"),
      link("n_name00000001", "#our-pricing"),
      link("n_other0000001", "#team"),
      link("n_none00000001", "#nowhere"),
    ]);
    doc = apply(doc, [
      { type: "node.setAnchor", params: { nodeId: "n_text00000001", anchor: "answers" } },
      {
        type: "page.add",
        params: {
          pageId: "p_about0000001",
          rootId: "n_aboutroot001",
          name: "About",
          slug: "about",
        },
      },
      {
        type: "node.insert",
        params: {
          parentId: "n_aboutroot001",
          node: { id: "n_team00000001", type: "section", children: [] },
        },
      },
      { type: "node.setAnchor", params: { nodeId: "n_team00000001", anchor: "team" } },
    ]);
    const broken = of(analyze(doc), "broken-link");
    expect(broken.map((f) => [f.nodeId, f.fix?.[0]?.params])).toEqual([
      ["n_case00000001", { nodeId: "n_case00000001", props: { href: "#answers" } }],
      ["n_name00000001", { nodeId: "n_heading00001", anchor: "our-pricing" }],
      ["n_other0000001", { nodeId: "n_other0000001", props: { href: "/about#team" } }],
      ["n_none00000001", undefined],
    ]);
    expectFixesWork(doc);
  });

  it("notes an entrance that hides a scroll reveal", () => {
    const doc = page([
      {
        type: "text",
        props: { text: "x" },
        motion: { entrance: { preset: "fade" }, scroll: { preset: "reveal", intensity: 1 } },
      },
    ]);
    expect(of(analyze(doc), "motion-conflict")).toHaveLength(1);
    expectFixesWork(doc);
  });
});

describe("icon-only buttons", () => {
  const withButton = (label: string, a11y?: string) =>
    apply(page([]), [
      {
        type: "asset.add",
        params: {
          asset: {
            id: "a_icon00000001",
            kind: "vector",
            name: "arrow",
            viewBox: [0, 0, 24, 24],
            nodes: {
              v_line00000001: {
                id: "v_line00000001",
                type: "line",
                x1: 0,
                y1: 0,
                x2: 24,
                y2: 24,
              },
            },
            rootIds: ["v_line00000001"],
            origin: "drawn",
          },
        },
      },
      {
        type: "node.insert",
        params: {
          parentId: "n_section00001",
          node: {
            id: "n_button000001",
            type: "button",
            props: { label, icon: { assetId: "a_icon00000001" } },
            ...(a11y && { a11y: { label: a11y } }),
          },
        },
      },
    ]);

  it("asks for a name when there is neither a label nor an accessible label", () => {
    const findings = analyze(withButton(""));
    expect(of(findings, "icon-button-name")).toMatchObject([
      { severity: "error", nodeId: "n_button000001" },
    ]);
    expect(of(findings, "empty-content")).toEqual([]);
    expect(of(analyze(withButton("", "Next")), "icon-button-name")).toEqual([]);
    expect(of(analyze(withButton("Next")), "icon-button-name")).toEqual([]);
  });

  it("warns when a lone icon hardly differs from its button", () => {
    const doc = apply(withButton("", "Close"), [
      {
        type: "node.updateStyle",
        params: {
          nodeId: "n_button000001",
          target: "base",
          set: { backgroundColor: "#000000", color: "#ffffff" },
        },
      },
    ]);
    const faint = structuredClone(doc);
    const icon = faint.assets.a_icon00000001;
    if (icon?.kind !== "vector") throw new Error("setup");
    for (const shape of Object.values(icon.nodes)) shape.stroke = "#222222";
    expect(of(analyze(faint), "contrast").map((f) => f.message)).toEqual([
      expect.stringContaining("icon contrast"),
    ]);
    for (const shape of Object.values(icon.nodes)) shape.stroke = "#ffffff";
    expect(of(analyze(faint), "contrast")).toEqual([]);
  });
});

describe("remembering", () => {
  const drain = (analyzer: ReturnType<typeof createAnalyzer>, doc: RuneDocument) => {
    const steps = analyzer.run(doc);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  };
  const text = (id: string): NodeSpec => ({ id, type: "text", props: { text: "Hello" } });

  it("answers the same as a fresh check, and only reworks what changed", () => {
    const doc = page([text("n_one000000001"), text("n_two000000001")]);
    const analyzer = createAnalyzer();
    expect(drain(analyzer, doc)).toEqual(analyze(doc));
    drain(analyzer, doc);
    expect(analyzer.stats).toEqual({ pages: 0, nodes: 0 });
    const next = apply(doc, [
      {
        type: "node.updateStyle",
        params: { nodeId: "n_one000000001", target: "base", set: { color: "#eeeeee" } },
      },
    ]);
    const found = drain(analyzer, next);
    expect(analyzer.stats).toEqual({ pages: 1, nodes: 1 });
    expect(found).toEqual(analyze(next));
  });

  it("keeps a page's measured findings while a later run brings no layout for it", () => {
    const doc = page([text("n_one000000001")]);
    const analyzer = createAnalyzer();
    const layout = [
      { viewport: "mobile" as const, pageId: doc.pageOrder[0], overflow: ["n_one000000001"] },
    ];
    const steps = analyzer.run(doc, { layout });
    while (!steps.next().done);
    expect(of(drain(analyzer, doc), "overflow")).toHaveLength(1);
  });

  it("judges colours in the modes where they are, again only where a mode is used", () => {
    const op = (type: string, params: Record<string, unknown>): Operation => ({ type, params });
    const base = page([
      text("n_plain0000001"),
      {
        id: "n_frame0000001",
        type: "frame",
        style: { base: { backgroundColor: { token: "color.bg" } } },
        children: [text("n_night0000001")],
      },
    ]);
    const dark = apply(base, [
      op("modeGroup.add", {
        groupId: "g_theme001",
        name: "Theme",
        modes: [
          { id: "i_light001", name: "Light" },
          { id: "i_dark0001", name: "Dark" },
        ],
      }),
      op("mode.setValue", {
        groupId: "g_theme001",
        modeId: "i_dark0001",
        group: "color",
        key: "bg",
        value: "#111111",
      }),
      op("node.setMode", {
        nodeId: "n_frame0000001",
        groupId: "g_theme001",
        modeId: "i_dark0001",
      }),
    ]);
    const analyzer = createAnalyzer();
    // Dark ground, and still the dark words of the light theme.
    expect(of(drain(analyzer, dark), "contrast").map((f) => f.nodeId)).toEqual(["n_night0000001"]);
    const fixed = apply(dark, [
      op("mode.setValue", {
        groupId: "g_theme001",
        modeId: "i_dark0001",
        group: "color",
        key: "text",
        value: "#eeeeee",
      }),
    ]);
    expect(of(drain(analyzer, fixed), "contrast")).toEqual([]);
    // The frame and the words in it; not the plain ones, nor the section.
    expect(analyzer.stats).toEqual({ pages: 1, nodes: 2 });
  });
});
