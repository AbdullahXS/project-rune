import type { SceneFrame } from "@rune/motion";
import { BoxGeometry, InstancedMesh, Matrix4, MeshPhysicalMaterial, SphereGeometry } from "three";
import { describe, expect, it } from "vitest";
import type { Look } from "../src/scene/materials.ts";
import type { Drawn } from "../src/scene/objects.ts";
import { radiance, STUDIO_SETS, shown } from "../src/scene/studio-sets.ts";
import {
  countTriangles,
  depthOf,
  MATERIAL_TEXELS,
  octahedral,
  packNodes,
  packTriangles,
  Surfaces,
  traceMesh,
} from "../src/trace/geometry.ts";
import { canTrace } from "../src/trace/index.ts";
import { TRACE } from "../src/trace/shader.ts";
import { skyDirection, skyOf, studioSky } from "../src/trace/sky.ts";
import { treeOver } from "../src/trace/tree.ts";

const look = (color: string): Look => ({
  material: new MeshPhysicalMaterial({ color }),
  depth: null as never,
  surface: "opaque",
});
const drawn = (geometry: BoxGeometry | SphereGeometry, places: Matrix4[], looks: Look[]): Drawn => {
  const mesh = new InstancedMesh(geometry, looks[0]!.material, places.length);
  places.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
  });
  return { solid: "o", mesh, looks, casts: true };
};
const outward = (corners: Float32Array, centre: (t: number) => number) => {
  for (let t = 0; t < corners.length / 9; t++) {
    const p = (k: number, i: number) => corners[t * 9 + k * 3 + i]! - (i === 0 ? centre(t) : 0);
    const e = [0, 1, 2].map((i) => p(1, i) - p(0, i));
    const f = [0, 1, 2].map((i) => p(2, i) - p(0, i));
    const n = [
      e[1]! * f[2]! - e[2]! * f[1]!,
      e[2]! * f[0]! - e[0]! * f[2]!,
      e[0]! * f[1]! - e[1]! * f[0]!,
    ];
    if (n[0]! * p(0, 0) + n[1]! * p(0, 1) + n[2]! * p(0, 2) <= 0) return false;
  }
  return true;
};

describe("shapes for ray tracing", () => {
  it("holds every copy where it stands, and mirrored ones the right way out", () => {
    const surfaces = new Surfaces();
    const places = [
      new Matrix4().makeTranslation(-10, 0, 0),
      new Matrix4().makeScale(-1, 1, 1).setPosition(10, 0, 0),
    ];
    const things = [drawn(new BoxGeometry(2, 2, 2), places, [look("#ff0000")])];
    const mesh = traceMesh(things, surfaces.of);
    expect(countTriangles(things)).toBe(24);
    expect(mesh.corners.length).toBe(24 * 9);
    expect(outward(mesh.corners, (t) => (t < 12 ? -10 : 10))).toBe(true);
    const table = surfaces.table;
    expect(table.count).toBe(1);
    expect([...table.data.slice(0, 3)]).toEqual([1, 0, 0]);
    expect(MATERIAL_TEXELS * 4).toBeGreaterThanOrEqual(68);
  });

  it("gives each group of faces its own material", () => {
    const surfaces = new Surfaces();
    const looks = ["#f00", "#0f0", "#00f", "#fff", "#000", "#888"].map(look);
    const mesh = traceMesh([drawn(new BoxGeometry(2, 2, 2), [new Matrix4()], looks)], surfaces.of);
    expect([...mesh.material]).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it("packs a tree a chip can walk with a short list, whatever the file", () => {
    // Triangles each twice as far out as the last make the usual tree a chain.
    const n = 3000;
    const corners = new Float32Array(n * 9);
    for (let t = 0; t < n; t++) {
      const x = 1.02 ** t;
      corners.set([x, 0, 0, x * 1.001, 0, 0, x, x * 0.001, 0], t * 9);
    }
    const tree = treeOver(corners);
    expect(depthOf(tree)).toBeLessThan(64);
    expect([...tree.order].sort((a, b) => a - b)).toEqual([...Array(n).keys()]);
    expect(packNodes(tree).length % (4096 * 4)).toBe(0);
    const mesh = traceMesh(
      [drawn(new SphereGeometry(1, 16, 8), [new Matrix4()], [look("#fff")])],
      new Surfaces().of,
    );
    const own = treeOver(mesh.corners);
    const { places } = packTriangles(mesh, own);
    expect(places[0]).toBe(mesh.corners[own.order[0]! * 9]);
  });

  it("keeps directions in two numbers", () => {
    for (const d of [
      [0, 0, 1],
      [0, 0, -1],
      [0.6, -0.8, 0],
      [-0.48, 0.6, -0.64],
    ] as [number, number, number][]) {
      const [u, v] = octahedral(...d);
      const z = 1 - Math.abs(u) - Math.abs(v);
      const t = Math.max(-z, 0);
      const back = [u + (u >= 0 ? -t : t), v + (v >= 0 ? -t : t), z];
      const size = Math.hypot(...back);
      back.forEach((n, i) => {
        expect(n / size).toBeCloseTo(d[i]!, 6);
      });
    }
  });
});

describe("light from all around as a table", () => {
  // Half a million places of the sky are added up.
  it("is as likely to be aimed at as it is bright", { timeout: 30_000 }, () => {
    const sky = studioSky("contrast");
    let whole = 0;
    for (let y = 0; y < sky.height; y++) {
      const solid =
        Math.sin(((y + 0.5) / sky.height) * Math.PI) *
        ((2 * Math.PI) / sky.width) *
        (Math.PI / sky.height);
      for (let x = 0; x < sky.width; x++) whole += sky.light[(y * sky.width + x) * 4 + 3]! * solid;
      expect(sky.row[(y + 1) * sky.width - 1]).toBeCloseTo(1, 4);
    }
    expect(whole).toBeCloseTo(1, 3);
    expect(sky.rows[sky.height - 1]).toBeCloseTo(1, 5);
    const set = STUDIO_SETS.contrast;
    const [x, y] = [300, 200];
    const c = radiance(set, skyDirection((x + 0.5) / 1024, (y + 0.5) / 512));
    expect(sky.light[(y * 1024 + x) * 4]).toBeCloseTo(
      (c[0] * set.level) / shown(set, [0, 0, 1]),
      3,
    );
  });

  it("is even where nothing shines", () => {
    const sky = skyOf(8, 4, (_x, _y, out) => {
      out.fill(0);
    });
    expect([...sky.rows]).toEqual([0.25, 0.5, 0.75, 1]);
    expect(sky.light[3]).toBeCloseTo(1 / (4 * Math.PI), 6);
  });
});

it("leaves scenes with haze to the usual renderer", () => {
  expect(canTrace({} as SceneFrame)).toBe(true);
  expect(canTrace({ haze: { density: 0.4 } } as SceneFrame)).toBe(false);
});

describe("the points paths are drawn from", () => {
  /** The shader's own words, run here: whole numbers of 32 bits, shifted without a sign. */
  const own = (name: string): ((v: number) => number) => {
    const [, body] = new RegExp(`uint ${name}\\(uint v\\) \\{([^}]*)\\}`).exec(TRACE(8)) ?? [];
    const js = body!.replace(/(0x[0-9a-f]+)u/g, "$1").replace(/>>/g, ">>>");
    return new Function(
      "flip",
      `return (v) => { ${js.replace(/return (.*);/, "return ($1) >>> 0;")} }`,
    )(name === "flip" ? null : own("flip")) as (v: number) => number;
  };

  it("fill the square evenly, so that more rays take grain away", () => {
    const [flip, second] = [own("flip"), own("second")];
    for (const bits of [4, 6, 8, 10]) {
      const side = 2 ** (bits / 2);
      const met = new Set<number>();
      for (let i = 0; i < 2 ** bits; i++) {
        const [x, y] = [flip(i) / 2 ** 32, second(i) / 2 ** 32];
        met.add(Math.floor(x * side) * side + Math.floor(y * side));
      }
      // One point in every field of the board.
      expect(met.size).toBe(2 ** bits);
    }
  });
});
