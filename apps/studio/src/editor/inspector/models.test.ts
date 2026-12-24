import {
  commit,
  createDocument,
  type RuneNode,
  type StyleSet,
  sequentialIds,
} from "@rune/document";
import { contrastRatio, parseColor } from "@rune/graphics";
import { describe, expect, it } from "vitest";
import { clampWidth, parseWidths } from "../../workspaces/arrangement.ts";
import { sizingChange, sizingOf, stretchOf } from "./AutoLayout.tsx";
import { answerOf, prominenceFor, purposesFor, scaleAir, tellingKeys } from "./guided-model.ts";
import { wornLook } from "./LooksBar.tsx";
import { inferLayout, layoutKind } from "./layout-commands.ts";
import { groupsIn, pasteGroup, pasteParts, wear } from "./looks.ts";
import { toggleEdge } from "./panels/ArrangePanel.tsx";
import { linkOf, sidesOf } from "./panels/BoxModel.tsx";
import { moveHandle } from "./panels/CurveEditor.tsx";
import {
  applySet,
  currentSet,
  curveOf,
  differences,
  stateSets,
  statesFor,
} from "./states/state-model.ts";
import { dragLine, writeColumns } from "./track-model.ts";
import { computedKeyword } from "./value-fields.tsx";

const node = (style: StyleSet, type = "button") => ({ id: "n1", type, style }) as RuneNode;

describe("layout", () => {
  it("finds direction, order and spacing of boxes placed by hand", () => {
    const at = (x: number, y: number) => ({ x, y, w: 100, h: 40 });
    expect(inferLayout([at(240, 3), at(0, 0), at(120, 5)])).toEqual({
      kind: "row",
      order: [1, 2, 0],
      gap: 20,
    });
    expect(inferLayout([at(0, 60), at(10, 0)])).toEqual({ kind: "column", order: [1, 0], gap: 20 });
    expect(layoutKind("flex", undefined)).toBe("row");
    expect(layoutKind("block", "row")).toBe("none");
  });

  it("shares, fixes and never loses a track", () => {
    expect(dragLine([{ fr: 1 }, { fr: 1 }], [100, 100], 0, 50)).toEqual([{ fr: 1.5 }, { fr: 0.5 }]);
    expect(dragLine([200, { fr: 1 }], [200, 100], 0, -40)).toEqual([160, { fr: 1 }]);
    const [a, b] = dragLine([{ fr: 1 }, { fr: 1 }], [100, 100], 0, 900) as { fr: number }[];
    expect(b!.fr).toBeGreaterThan(0);
    expect(a!.fr + b!.fr).toBeCloseTo(2);
    expect(writeColumns([{ fr: 1 }, { fr: 1 }]).set).toEqual({ gridColumns: 2 });
    expect(writeColumns([{ fr: 2 }, { fr: 1 }]).unset).toEqual(["gridColumns"]);
  });

  it("knows what fills on its own, and how to stop it", () => {
    const own = { display: "block", position: "static", alignSelf: "auto", justifySelf: "auto" };
    const column = {
      display: "flex",
      flexDirection: "column",
      alignItems: "normal",
      justifyItems: "normal",
    };
    expect(stretchOf("width", own, column)).toBe("line");
    expect(stretchOf("height", own, column)).toBeNull();
    expect(stretchOf("width", own, { ...column, alignItems: "center" })).toBeNull();
    expect(stretchOf("width", own, { ...column, display: "block" })).toBe("flow");
    expect(sizingOf({}, "width", false, "line")).toBe("fill");
    expect(sizingChange("width", false, "hug", 9, "line").set).toEqual({ alignSelf: "flex-start" });
  });

  it("reads the browser's words for alignment, old and new", () => {
    expect(computedKeyword("alignItems", "flow-end")).toBe("flex-end");
    expect(computedKeyword("alignItems", "normal")).toBe("stretch");
    expect(computedKeyword("justifyContent", "normal")).toBe("flex-start");
    expect(computedKeyword("overflow", "visible")).toBe("visible");
  });

  it("links the sides that agree", () => {
    expect(linkOf([1, 1, 1, 1])).toBe("all");
    expect(linkOf([1, 2, 1, 2])).toBe("pairs");
    expect(linkOf([1, 2, 3, 2])).toBe("each");
    expect(sidesOf("Left", "pairs")).toEqual(["Left", "Right"]);
  });

  it("holds and releases edges", () => {
    expect(toggleEdge("start", "end")).toBe("both");
    expect(toggleEdge("both", "start")).toBe("end");
    expect(toggleEdge("end", "end")).toBe("center");
    expect(toggleEdge("scale", "start")).toBe("start");
  });

  it("reads only sensible panel widths", () => {
    expect(parseWidths('{"left":9999,"right":"x"}')).toEqual({ left: 480 });
    expect(parseWidths("nonsense")).toEqual({});
    expect(parseWidths("null")).toEqual({});
    expect(clampWidth("right", 10)).toBe(248);
  });
});

describe("states", () => {
  const all = statesFor("button");
  const look = (fill: string | null, text: string, behind: string) => ({
    fill,
    text,
    behind,
    accent: "#3D5AFE",
    hasText: true,
  });

  it("makes sets that keep the words as readable as they were, on light and dark", () => {
    for (const [fill, text, behind] of [
      ["#3D5AFE", "#FFFFFF", "#FFFFFF"],
      ["#FFE08A", "#1A1300", "#000000"],
      ["#101217", "#FFFFFF", "#000000"],
    ] as const) {
      const at = (c: string) => parseColor(c)!;
      const start = contrastRatio(at(fill), at(text));
      const sets = stateSets(look(fill, text, behind), all);
      expect(sets).toHaveLength(4);
      for (const set of sets) {
        for (const state of ["hover", "pressed"] as const) {
          const bg = set.styles[state]?.backgroundColor as string | undefined;
          if (bg)
            expect(contrastRatio(at(bg), at(text))).toBeGreaterThanOrEqual(Math.min(start, 7));
        }
        expect(set.styles.focus?.boxShadow).toBeTruthy();
        expect(set.styles.disabled).toBeTruthy();
      }
    }
  });

  it("applies a set as valid operations, recognises it, and takes it away again", () => {
    const sets = stateSets(look("#3D5AFE", "#FFFFFF", "#FFFFFF"), all);
    let doc = createDocument({ name: "T", ids: sequentialIds() });
    const rootId = Object.values(doc.pages)[0]!.rootId;
    const run = (ops: Parameters<typeof commit>[1]) => {
      const r = commit(doc, ops, { actor: "user" });
      if (!r.ok) throw new Error(r.error.message);
      doc = r.doc;
    };
    run([
      {
        type: "node.insert",
        params: { parentId: rootId, node: { type: "section", children: [{ type: "button" }] } },
      },
    ]);
    const id = Object.values(doc.nodes).find((n) => n.type === "button")!.id;
    for (const set of sets) {
      run(applySet(doc.nodes[id]!, set));
      expect(currentSet(doc.nodes[id]!, sets)).toBe(set.id);
    }
    run(applySet(doc.nodes[id]!, null));
    expect(all.every((s) => !doc.nodes[id]!.style[s])).toBe(true);
  });

  it("lists what a state changes and what was there before", () => {
    const n = node({ base: { opacity: 1 }, tablet: { opacity: 0.9 }, hover: { opacity: 0.5 } });
    expect(differences(n, "hover", "desktop")).toEqual([{ key: "opacity", from: 1, to: 0.5 }]);
    expect(differences(n, "hover", "mobile")[0]?.from).toBe(0.9);
    expect(differences(n, "tablet", "tablet")[0]).toEqual({ key: "opacity", from: 1, to: 0.9 });
  });

  it("keeps curves inside what a browser accepts", () => {
    expect(moveHandle([0.2, 0, 0, 1], 0, 4, 9)).toEqual([1, 1.4, 0, 1]);
    expect(curveOf("linear", createDocument({ name: "T" }).dna)).toEqual([0, 0, 1, 1]);
  });
});

describe("guided", () => {
  const { dna } = createDocument({ name: "T" });
  it("recognises its own answers", () => {
    for (const type of ["button", "frame"] as const) {
      for (const [question, answers] of [
        ["purpose", purposesFor(type, dna)],
        ["prominence", prominenceFor(type, dna)],
      ] as const) {
        expect(answers.length).toBeGreaterThan(2);
        for (const a of answers) {
          const keys = tellingKeys(question);
          expect(answerOf(answers, keys, (k) => a.look[k])).toBe(a.id);
        }
      }
    }
    expect(purposesFor("image", dna)).toEqual([]);
  });
  it("scales the air in proportion", () => {
    const from = { paddingTop: 10, paddingRight: 20, paddingBottom: 10, paddingLeft: 20, gap: 8 };
    expect(scaleAir(from, 40, true)).toEqual({
      paddingTop: 20,
      paddingRight: 40,
      paddingBottom: 20,
      paddingLeft: 40,
      gap: 16,
    });
  });
});

describe("looks", () => {
  const source: StyleSet = {
    base: { color: "#111111", backgroundColor: "#222222", width: 200, lineHeight: 1.5 },
    hover: { opacity: 0.5 },
    mobile: { width: 90 },
  };
  it("sorts properties and pastes only the chosen parts", () => {
    expect(
      ["lineHeight", "minHeight", "borderTopLeftRadius", "outlineWidth"].map(pasteGroup),
    ).toEqual(["Text", "Size", "Corners", "Stroke"]);
    expect(groupsIn(source)).toEqual(["Text", "Fill", "Size", "States", "Tablet and mobile"]);
    const target = node({ base: { color: "#999999", gap: 4, backgroundColor: "#333333" } });
    expect(pasteParts(target, source, new Set(["Fill"]))).toEqual([
      {
        type: "node.updateStyle",
        params: {
          nodeId: "n1",
          target: "base",
          set: { color: "#999999", gap: 4, backgroundColor: "#222222" },
        },
      },
    ]);
  });
  it("swaps whole looks, and follows undo", () => {
    const a: StyleSet = { base: { opacity: 1 } };
    const b: StyleSet = { base: { opacity: 0.2 }, hover: { opacity: 1 } };
    expect(wear(node(b), a).map((o) => (o.params as { target: string }).target)).toEqual([
      "base",
      "hover",
    ]);
    expect(wornLook({ A: a, B: b, wearing: "A" }, a)).toBe("A");
    expect(wornLook({ A: a, B: b, wearing: "A" }, b)).toBe("B");
  });
});
