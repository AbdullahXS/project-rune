import { sequentialIds, type VectorAsset, type VectorNode } from "@rune/document";
import { describe, expect, it } from "vitest";
import { flattenPath, hitTest, parsePath } from "../src/index.ts";
import { buildFrom, type Region, regionsOf } from "../src/regions.ts";

const rect = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
): VectorNode => ({
  id,
  type: "rect",
  x,
  y,
  width: w,
  height: h,
  fill,
});
const circle = (id: string, cx: number, cy: number, r: number, fill: string): VectorNode => ({
  id,
  type: "ellipse",
  cx,
  cy,
  rx: r,
  ry: r,
  fill,
});
const asset = (nodes: VectorNode[], rootIds = nodes.map((n) => n.id)): VectorAsset => ({
  id: "a_shapes001",
  kind: "vector",
  name: "Shapes",
  viewBox: [0, 0, 100, 100],
  nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  rootIds,
  origin: "drawn",
});
const area = (d: string) =>
  Math.abs(
    flattenPath(parsePath(d), 64).reduce(
      (sum, { points }) =>
        sum +
        points.reduce((a, p, i) => {
          const q = points[(i + 1) % points.length]!;
          return a + (p.x * q.y - q.x * p.y) / 2;
        }, 0),
      0,
    ),
  );
const found = (a: VectorAsset, ids = a.rootIds): Region[] => {
  const r = regionsOf(a, ids);
  if (!r.ok) throw new Error(r.reason);
  return r.regions;
};
const of = (regions: Region[], ...members: string[]) =>
  regions.filter((r) => r.members.join() === members.join());

describe("areas of overlapping shapes", () => {
  it("finds every area of three circles, with what lies there", () => {
    const three = asset([
      circle("v_a", 40, 40, 25, "#ff0000"),
      circle("v_b", 60, 40, 25, "#00ff00"),
      circle("v_c", 50, 58, 25, "#0000ff"),
    ]);
    const regions = found(three);
    expect(regions).toHaveLength(7);
    expect(of(regions, "v_a", "v_b", "v_c")).toHaveLength(1);
    const total = of(regions, "v_a")
      .concat(
        of(regions, "v_a", "v_b"),
        of(regions, "v_a", "v_c"),
        of(regions, "v_a", "v_b", "v_c"),
      )
      .reduce((sum, r) => sum + area(r.d), 0);
    expect(total).toBeCloseTo(Math.PI * 625, -1);
  });

  it("splits a bar that is crossed, and finds the gap that four bars enclose", () => {
    const cross = asset([
      rect("v_a", 0, 40, 100, 20, "#ff0000"),
      rect("v_b", 40, 0, 20, 100, "#00ff00"),
    ]);
    expect(found(cross)).toHaveLength(5);
    const frame = asset([
      rect("v_a", 0, 0, 100, 20, "#ff0000"),
      rect("v_b", 0, 80, 100, 20, "#00ff00"),
      rect("v_c", 0, 0, 20, 100, "#0000ff"),
      rect("v_d", 80, 0, 20, 100, "#ffff00"),
    ]);
    const gap = of(found(frame));
    expect(gap).toHaveLength(1);
    expect(area(gap[0]!.d)).toBeCloseTo(3600, 1);
  });

  it("says why there are none", () => {
    const line: VectorNode = { id: "v_l", type: "line", x1: 0, y1: 0, x2: 9, y2: 9 };
    expect(regionsOf(asset([line]), ["v_l"])).toMatchObject({ ok: false });
  });
});

describe("building shapes from areas", () => {
  const two = asset([
    rect("v_a", 0, 0, 40, 40, "#ff0000"),
    rect("v_b", 20, 20, 40, 40, "#0000ff"),
    rect("v_far", 80, 80, 10, 10, "#00ff00"),
  ]);

  it("unites areas; the rest of each shape stays, untouched ones are the very same", () => {
    const regions = found(two);
    const chosen = [...of(regions, "v_a"), ...of(regions, "v_a", "v_b")];
    const made = buildFrom(two, two.rootIds, chosen, "unite", sequentialIds());
    if (!made.ok) throw new Error(made.reason);
    expect(made.asset.nodes.v_a).toBeUndefined();
    expect(made.asset.nodes.v_far).toBe(two.nodes.v_far);
    const shape = made.asset.nodes[made.made!]!;
    expect(shape).toMatchObject({ type: "path", fill: "#ff0000" });
    expect(area((shape as { d: string }).d)).toBeCloseTo(1600, 1);
    // One outline: the edge between the two areas is gone.
    expect((shape as { d: string }).d.match(/M/g)).toHaveLength(1);
    expect(area((made.asset.nodes.v_b as { d: string }).d)).toBeCloseTo(1200, 1);
    expect(hitTest(made.asset, { x: 30, y: 30 }, 0)).toBe(made.made);
    expect(hitTest(made.asset, { x: 50, y: 50 }, 0)).toBe("v_b");
  });

  it("joins round areas without seams", () => {
    const round = asset([
      circle("v_a", 40, 50, 30, "#ff0000"),
      circle("v_b", 60, 50, 30, "#0000ff"),
    ]);
    const made = buildFrom(round, round.rootIds, found(round), "unite", sequentialIds());
    if (!made.ok) throw new Error(made.reason);
    expect(made.asset.rootIds).toEqual([made.made]);
    const { d } = made.asset.nodes[made.made!] as { d: string };
    expect(d.match(/M/g)).toHaveLength(1);
    const lens = 2 * 900 * Math.acos(20 / 60) - 10 * Math.sqrt(3600 - 400);
    expect(area(d)).toBeCloseTo(2 * Math.PI * 900 - lens, -1);
  });

  it("removes an area from every shape that lies there", () => {
    const chosen = of(found(two), "v_a", "v_b");
    const made = buildFrom(two, two.rootIds, chosen, "remove", sequentialIds());
    if (!made.ok) throw new Error(made.reason);
    expect(made.made).toBeNull();
    expect(hitTest(made.asset, { x: 30, y: 30 }, 0)).toBeNull();
    expect(area((made.asset.nodes.v_a as { d: string }).d)).toBeCloseTo(1200, 1);
    expect(area((made.asset.nodes.v_b as { d: string }).d)).toBeCloseTo(1200, 1);
  });

  it("works inside a group and with turned shapes", () => {
    const turned = {
      ...rect("v_b", -20, -20, 40, 40, "#0000ff"),
      transform: { x: 40, y: 40, rotate: 45, scaleX: 1, scaleY: 1 },
    } as VectorNode;
    const grouped = asset(
      [
        rect("v_a", 0, 0, 40, 40, "#ff0000"),
        turned,
        { id: "v_g", type: "group", children: ["v_a", "v_b"] },
      ],
      ["v_g"],
    );
    const regions = found(grouped, ["v_a", "v_b"]);
    expect(regions).toHaveLength(3);
    const made = buildFrom(
      grouped,
      ["v_a", "v_b"],
      of(regions, "v_a", "v_b"),
      "unite",
      sequentialIds(),
    );
    if (!made.ok) throw new Error(made.reason);
    expect(made.asset.rootIds).toEqual(["v_g"]);
    expect(made.asset.nodes.v_g).toMatchObject({ children: ["v_a", "v_b", made.made] });
  });
});
