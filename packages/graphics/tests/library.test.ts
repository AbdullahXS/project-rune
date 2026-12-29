import {
  commit,
  createDocument,
  defaultDNA,
  sequentialIds,
  VectorAssetSchema,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { SOLID_ICON_DATA } from "../src/icons.solid.data.ts";
import {
  alignRects,
  assetBounds,
  createShape,
  distributeRects,
  hitOrder,
  hitTest,
  ICONS,
  iconAsset,
  importSvg,
  listPaints,
  mapPaintsToTokens,
  replacePaint,
  SHAPES,
  searchIcons,
  shapeSegments,
  snapRect,
  solidIconAsset,
  toPathNode,
  vectorToSvg,
} from "../src/index.ts";

const valid = (asset: ReturnType<typeof createShape>) => {
  expect(VectorAssetSchema.safeParse(asset).success).toBe(true);
  const doc = createDocument({ name: "t" });
  const result = commit(doc, [{ type: "asset.add", params: { asset } }], { actor: "user" });
  expect(result.ok).toBe(true);
};

describe("shapes", () => {
  it("offers at least 60 shapes that fit their view box", () => {
    expect(SHAPES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(SHAPES.map((s) => s.name)).size).toBe(SHAPES.length);
    for (const shape of SHAPES) {
      const asset = shape.create({}, { ids: sequentialIds() });
      valid(asset);
      const box = assetBounds(asset);
      const [, , w, h] = asset.viewBox;
      expect(box, shape.id).not.toBeNull();
      expect(box!.x, shape.id).toBeGreaterThanOrEqual(-0.5);
      expect(box!.y, shape.id).toBeGreaterThanOrEqual(-0.5);
      expect(box!.x + box!.width, shape.id).toBeLessThanOrEqual(w + 0.5);
      expect(box!.y + box!.height, shape.id).toBeLessThanOrEqual(h + 0.5);
    }
  });

  it("clamps hostile parameters", () => {
    for (const shape of SHAPES) {
      const params = Object.fromEntries(Object.keys(shape.params).map((k) => [k, 1e12]));
      valid(shape.create(params, { ids: sequentialIds() }));
    }
  });

  it("converts primitives to paths", () => {
    const asset = createShape("rounded-rect", {}, { ids: sequentialIds() });
    const node = Object.values(asset.nodes)[0]!;
    if (node.type === "group") throw new Error("unexpected");
    expect(toPathNode(node).d.startsWith("M16 0L144 0A16 16")).toBe(true);
    expect(shapeSegments(toPathNode(node))).toEqual(shapeSegments(node));
  });
});

describe("icons", () => {
  it("has over 200 valid icons", () => {
    expect(ICONS.length).toBeGreaterThanOrEqual(200);
    for (const icon of ICONS) {
      const asset = iconAsset(icon.name, { ids: sequentialIds() });
      expect(VectorAssetSchema.safeParse(asset).success, icon.name).toBe(true);
      expect(assetBounds(asset), icon.name).not.toBeNull();
    }
    valid(iconAsset("heart"));
  });

  it("has solid and two-tone icons that stay on their grid", () => {
    expect(SOLID_ICON_DATA.length).toBeGreaterThan(1000);
    for (const row of SOLID_ICON_DATA) {
      for (const twoTone of [false, true]) {
        const asset = solidIconAsset(row, { ids: sequentialIds(), twoTone });
        expect(VectorAssetSchema.safeParse(asset).success, row[0]).toBe(true);
        const box = assetBounds(asset);
        expect(box, row[0]).not.toBeNull();
        expect(Math.min(box!.x, box!.y), row[0]).toBeGreaterThanOrEqual(-1);
        expect(Math.max(box!.x + box!.width, box!.y + box!.height), row[0]).toBeLessThanOrEqual(
          257,
        );
      }
    }
    const two = solidIconAsset(SOLID_ICON_DATA[0]!, { twoTone: true });
    expect(two.rootIds.map((id) => two.nodes[id]?.opacity)).toEqual([0.2, undefined]);
    valid(two);
  });

  it("searches names and keywords", () => {
    expect(searchIcons("heart")[0]?.name).toBe("heart");
    expect(searchIcons("shopping").length).toBeGreaterThan(1);
    expect(searchIcons("zzzz")).toEqual([]);
    expect(() => iconAsset("__proto__")).toThrow();
  });

  it("renders a token stroke as a CSS variable or a literal", () => {
    const asset = iconAsset("check", { ids: sequentialIds() });
    expect(vectorToSvg(asset)).toContain('style="stroke:var(--color-text)"');
    const standalone = vectorToSvg(asset, {
      standalone: true,
      resolveColor: (t) => defaultDNA().color[t.slice(6)]?.value,
    });
    expect(standalone).toContain('stroke="#101217"');
    expect(standalone).toContain("xmlns=");
    expect(importSvg(standalone).ok).toBe(true);
  });
});

describe("recolour", () => {
  it("lists, maps and replaces paints", () => {
    const result = importSvg(
      '<svg viewBox="0 0 4 4"><rect width="2" height="2" fill="#3d5bfd"/><rect width="2" height="2" fill="#000" stroke="#3D5BFD"/></svg>',
    );
    if (!result.ok) throw new Error(result.reason);
    expect(listPaints(result.asset)).toHaveLength(2);
    const mapped = mapPaintsToTokens(result.asset, defaultDNA().color, 0.05);
    expect(listPaints(mapped).map((p) => p.paint)).toContainEqual({ token: "color.accent" });
    expect(listPaints(mapped).map((p) => p.paint)).toContain("#000000");
    const replaced = replacePaint(mapped, { token: "color.accent" }, "#FF0000");
    expect(listPaints(replaced)[0]).toMatchObject({ paint: "#FF0000" });
  });
});

describe("hit testing and layout", () => {
  it("finds the topmost shape", () => {
    const result = importSvg(
      '<svg viewBox="0 0 20 20"><rect width="10" height="10"/><circle cx="10" cy="10" r="5"/><path d="M0 18H20" fill="none" stroke="#000"/></svg>',
      { ids: sequentialIds() },
    );
    if (!result.ok) throw new Error(result.reason);
    const [rect, circle, line] = result.asset.rootIds as [string, string, string];
    expect(hitOrder(result.asset)).toEqual([line, circle, rect]);
    expect(hitTest(result.asset, { x: 8, y: 8 })).toBe(circle);
    expect(hitTest(result.asset, { x: 2, y: 2 })).toBe(rect);
    expect(hitTest(result.asset, { x: 3, y: 19 })).toBe(line);
    expect(hitTest(result.asset, { x: 19, y: 2 })).toBeNull();
  });

  it("aligns, distributes and snaps", () => {
    const rects = [
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 12, y: 5, width: 20, height: 10 },
      { x: 90, y: 9, width: 10, height: 10 },
    ];
    expect(alignRects(rects, "top").map((r) => r.y)).toEqual([0, 0, 0]);
    expect(alignRects(rects, "center")[0]?.x).toBe(45);
    expect(distributeRects(rects, "horizontal").map((r) => r.x)).toEqual([0, 40, 90]);
    const snap = snapRect(
      { x: 13, y: 100, width: 10, height: 10 },
      { candidates: [rects[0]!], guides: { y: [104] }, threshold: 4 },
    );
    expect(snap).toMatchObject({ dx: -3, dy: -1 });
    expect(snap.lines.map((l) => [l.axis, l.position])).toEqual([
      ["x", 10],
      ["y", 104],
    ]);
  });
});
