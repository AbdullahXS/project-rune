import { createDocument, type Drafting, sequentialIds, type VectorAsset } from "@rune/document";
import { blankDrafting, type Of, withRule } from "@rune/drafting";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { placeDrafting } from "./make.ts";
import { DraftSession } from "./session.ts";
import {
  type Context,
  DRAW_TOOLS,
  IDLE,
  type Spot,
  type Step,
  type Tool,
  type Typed,
  type Work,
} from "./tools.ts";

function open(drafting = blankDrafting()) {
  const doc = createDocument({
    name: "T",
    ids: sequentialIds("t"),
    now: "2026-01-01T00:00:00.000Z",
  });
  const store = createEditorStore({ doc, save: async () => {}, mode: "advanced" });
  expect(placeDrafting(store, "Plan", drafting)).toBe(true);
  const id = store.getState().vectorAssetId as string;
  const asset = () => store.getState().doc.assets[id] as VectorAsset & { drafting: Drafting };
  const node = () =>
    Object.values(store.getState().doc.nodes).find(
      (n) => n.type === "vector" && n.props.assetId === id,
    );
  return { store, id, asset, node, session: new DraftSession(store, id, asset().drafting) };
}
let n = 0;
const context = (session: DraftSession, typed: Typed = {}): Context => ({
  session,
  typed,
  newId: () => `e_new${String(n++).padStart(6, "0")}`,
  options: {
    layer: "l_outline",
    measure: "auto",
    corners: "sharp",
    pattern: "lines",
    spacing: 3,
    angle: 45,
    reading: "area",
    textHeight: 3.5,
  },
});
const at = (session: DraftSession, p: [number, number], from?: [number, number]): Spot => {
  const s = session.snapper.snap(p, { reach: 0.5, from: from ?? null });
  return s
    ? { p: s.p, anchor: s.anchor, kind: s.kind, ...(s.side && { side: s.side }) }
    : { p, anchor: { p }, kind: null };
};
/** Clicks through a tool as the stage does; every place may come with typed values. */
function use(session: DraftSession, tool: Tool, places: [[number, number], Typed?][]): Step {
  let work: Work = IDLE;
  let step: Step = { work };
  for (const [p, typed = {}] of places) {
    const spot = at(session, p);
    step = tool.click(context(session, typed), work, tool.place?.(work, spot, typed) ?? spot);
    if ("why" in step) return step;
    if ("change" in step) session.commit(step.label, step.change, { cut: step.cut ?? false });
    work = step.work;
  }
  return step;
}
const shapes = (d: Drafting) => Object.values(d.entities);

describe("a technical drawing in a project", () => {
  it("keeps typed lengths and angles exact", () => {
    const { session } = open();
    use(session, DRAW_TOOLS.line, [
      [[0, 0], { x: 1_000_000, y: 0 }],
      [[3, 9], { length: 1234.5, angle: 30 }],
    ]);
    const [e] = shapes(session.stored) as [Of<"line">];
    expect(Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])).toBeCloseTo(1234.5, 8);
    expect((Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0]) * 180) / Math.PI).toBeCloseTo(30, 9);
  });

  it("grows on the page with the drawing and stays true to scale; one undo takes a step back", () => {
    const { session, asset, node, store } = open();
    use(session, DRAW_TOOLS.rect, [[[0, 0]], [[1, 1], { width: 200, height: 100 }]]);
    const style = node()?.style.base as { width: number; height: number };
    const [, , w, h] = asset().viewBox;
    expect([style.width, style.height]).toEqual([w, h]);
    // 200 mm at 96 pixels an inch, plus the room for line ends.
    expect(w).toBeGreaterThan((200 / 25.4) * 96);
    expect(w).toBeLessThan((200 / 25.4) * 96 + 20);
    store.getState().undo();
    expect(shapes(asset().drafting)).toEqual([]);
    expect(asset().viewBox).not.toEqual([0, 0, w, h]);
    store.getState().redo();
    expect(shapes(asset().drafting)).toHaveLength(1);
  });

  it("stays in place on the page when its zero point has to move, and refuses what is too large", () => {
    const { session, asset, node, store } = open();
    use(session, DRAW_TOOLS.line, [[[0, 0]], [[1000, 0]]]);
    const left = () => (node()?.style.base as { left?: number } | undefined)?.left ?? Number.NaN;
    store.getState().dispatch(
      [
        {
          type: "node.updateStyle",
          params: {
            nodeId: node()?.id ?? "",
            target: "base",
            set: { left: 100, top: 50 },
            unset: [],
          },
        },
      ],
      { label: "Place" },
    );
    const first = left();
    expect(first).toBe(100);
    use(session, DRAW_TOOLS.line, [[[60_000, 0]], [[60_100, 0]]]);
    expect(asset().drafting.origin[0]).not.toBe(0);
    // Too wide for the page now, so it is shown smaller, still with its left end where it was.
    expect(Math.abs(left() - first)).toBeLessThan(5);
    let why = "";
    session.onRefuse = (w) => {
      why = w;
    };
    use(session, DRAW_TOOLS.line, [[[0, 0]], [[900_000, 0]]]);
    expect(why).toContain("too large for this scale");
    expect(shapes(session.stored)).toHaveLength(2);
    expect(session.book.drafting).toBe(session.stored);
  });

  it("measures what it is put on, and goes on measuring it", () => {
    const { session } = open();
    use(session, DRAW_TOOLS.rect, [[[0, 0]], [[200, 100]]]);
    use(session, DRAW_TOOLS.dimension, [[[60, 0]], [[100, -20]]]);
    const dim = shapes(session.stored).find((e) => e.type === "dimension") as Of<"dimension">;
    const label = () => session.book.pages.get(dim.id)?.picture.label;
    expect(label()).toBe("200");
    const box = shapes(session.stored).find((e) => e.type === "polyline") as Of<"polyline">;
    session.commit("Stretch", {
      set: [{ ...box, points: box.points.map((p) => [p[0] * 1.5, p[1]] as [number, number]) }],
      remove: [],
    });
    expect(label()).toBe("300");
  });

  it("keeps a dimension when the corner it holds is rounded", () => {
    const { session } = open();
    use(session, DRAW_TOOLS.rect, [[[0, 0]], [[200, 100]]]);
    use(session, DRAW_TOOLS.dimension, [[[60, 0]], [[100, -20]]]);
    use(session, DRAW_TOOLS.fillet, [
      [[100, 0], { radius: 10 }],
      [[200, 50], { radius: 10 }],
    ]);
    const dim = shapes(session.stored).find((e) => e.type === "dimension");
    expect(dim && session.book.pages.get(dim.id)?.picture.label).toBe("200");
  });

  it("hatches and measures a field between lines", () => {
    const { session } = open();
    for (const [a, b] of [
      [
        [0, 0],
        [100, 0],
      ],
      [
        [100, 0],
        [100, 50],
      ],
      [
        [100, 50],
        [0, 50],
      ],
      [
        [0, 50],
        [0, 0],
      ],
    ] as [[number, number], [number, number]][]) {
      use(session, DRAW_TOOLS.line, [[a], [b]]);
    }
    use(session, DRAW_TOOLS.hatch, [[[40, 25]]]);
    use(session, DRAW_TOOLS.reading, [[[40, 20]]]);
    const reading = shapes(session.stored).find((e) => e.type === "reading");
    expect(reading && session.book.pages.get(reading.id)?.picture.label).toContain("5000 mm²");
    expect(use(session, DRAW_TOOLS.hatch, [[[400, 25]]])).toHaveProperty("why");
  });

  it("keeps a rule while a neighbour is changed, and undoes both at once", () => {
    const { session, store, asset } = open();
    use(session, DRAW_TOOLS.line, [[[0, 0]], [[100, 0]]]);
    use(session, DRAW_TOOLS.line, [[[100, 0]], [[100, 50]]]);
    const [a, b] = shapes(session.stored) as [Of<"line">, Of<"line">];
    const made = withRule(session.stored.entities, [], "perpendicular", [{ e: a.id }, { e: b.id }]);
    if ("why" in made) throw new Error(made.why);
    session.commit("Rule", { set: made.set, remove: [] }, { sheet: { rules: made.rules } });
    session.commit("Turn", { set: [{ ...a, b: [100, 30] }], remove: [] });
    const [c, d] = [a, b].map((e) => asset().drafting.entities[e.id]) as [Of<"line">, Of<"line">];
    expect(c.b).toEqual([100, 30]);
    const [u, v] = [c, d].map((e) => [e.b[0] - e.a[0], e.b[1] - e.a[1]]) as [
      [number, number],
      [number, number],
    ];
    expect(Math.abs(u[0] * v[0] + u[1] * v[1])).toBeLessThan(1e-6);
    expect(Math.hypot(d.a[0] - 100, d.a[1] - 30)).toBeLessThan(1e-6);
    store.getState().undo();
    expect((asset().drafting.entities[a.id] as Of<"line">).b).toEqual([100, 0]);
  });

  it("writes only what changed into the history", () => {
    const plan = blankDrafting();
    for (let i = 0; i < 5000; i++) {
      const id = `e_${String(i).padStart(6, "0")}`;
      plan.entities[id] = {
        id,
        layer: "l_outline",
        type: "line",
        a: [i % 100, i / 100],
        b: [(i % 100) + 0.5, i / 100],
      };
    }
    const { session, store } = open(plan);
    const whole = JSON.stringify(store.getState().doc.assets).length;
    let size = 0;
    const real = store.getState().dispatch;
    store.setState({
      dispatch: (ops, options) => {
        size = JSON.stringify(ops).length;
        return real(ops, options);
      },
    });
    use(session, DRAW_TOOLS.line, [[[50.25, 200]], [[80.25, 230]]]);
    expect(shapes(session.stored)).toHaveLength(5001);
    expect(size).toBeLessThan(whole / 30);
  });
});
