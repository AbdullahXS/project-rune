/** What every mock-up is built with: a stage, surfaces that show a design, and simple furniture. */
import {
  createSceneObject,
  type IdFactory,
  type Material,
  type MeshAsset,
  type Vec3,
} from "@rune/document";
import type { Mesh } from "@rune/mesh";
import { type Place, type Shot, Stage } from "@rune/patterns/stage";
import { type Crease, creased, Form, type P3 } from "./forms.ts";

type Hex = `#${string}`;

export interface FaceSpec {
  id: string;
  label: string;
  /** Pixels of the design; the shape is what counts. */
  width: number;
  height: number;
  /** Shows the top of a long page, or a whole sheet. */
  kind: "screen" | "print";
  /** Colour of the cloth it is printed on: the ground of the design is left out. */
  cloth?: Hex;
}
export interface Mockup {
  id: string;
  name: string;
  words: string;
  group: "Screens" | "Print" | "Packaging" | "Goods" | "Places";
  faces: readonly FaceSpec[];
  build(kit: Kit): void;
}
export type MeshStore = (mesh: Mesh) => Pick<MeshAsset, "storage" | "stats">;
/** How far apart surfaces lie that belong on each other: closer ones flicker through. */
export const APART = 0.05;

export class Kit extends Stage {
  private readonly pictures: Readonly<Record<string, string>>;
  private readonly store: MeshStore;

  constructor(
    view: { width: number; height: number; duration: number },
    ids: IdFactory,
    /** The picture asset of each face; one that is missing shows the first. */
    pictures: Readonly<Record<string, string>>,
    store: MeshStore,
    set: ConstructorParameters<typeof Stage>[2],
  ) {
    super(view, ids, set);
    this.pictures = pictures;
    this.store = store;
  }

  private map(face: string) {
    const assetId = this.pictures[face] ?? (Object.values(this.pictures)[0] as string);
    return { source: { kind: "asset" as const, assetId } };
  }
  /** Paper, board, foil or cloth with the design printed on it. */
  printed(face: string, name: string, more: Partial<Material> = {}): string {
    return this.paint("matte", name, "#ffffff", {
      roughness: { v: 0.72 },
      maps: { color: this.map(face) },
      ...more,
    });
  }
  /** A lit display behind glass. */
  lit(face: string, name = "Screen", glow = 0.92): string {
    return this.paint("plastic", name, "#050506", {
      roughness: { v: 0.12 },
      clearcoat: { v: 0.5 },
      clearcoatRoughness: { v: 0.05 },
      emissive: { color: { v: "#ffffff" }, intensity: { v: glow } },
      maps: { emissive: this.map(face) },
    });
  }
  form(name: string, form: Form, materials: string[], p: Place = {}, edgeAngle = 40): string {
    const asset: MeshAsset = {
      id: this.ids("a"),
      kind: "mesh",
      name,
      origin: "generated",
      ...this.store(form.mesh()),
    };
    this.ops.push({ type: "asset.add", params: { asset } });
    const still = <T>(v: unknown, or: T) =>
      Array.isArray(v) ? { v } : ((v as { v: T } | undefined) ?? { v: or });
    return this.put(
      createSceneObject(
        "mesh",
        {
          name,
          assetId: asset.id,
          materials,
          edgeAngle,
          castShadow: true,
          receiveShadow: true,
          position: still(p.at, [0, 0, 0]) as never,
          rotation: still(p.turn, [0, 0, 0]) as never,
          scale: still(p.scale, [1, 1, 1]) as never,
          ...(p.parent && { parentId: p.parent }),
          ...p.more,
        },
        this.ids,
      ),
    );
  }

  /** Floor and wall in one sheet, with no line between them. */
  backdrop(colour: Hex, o: { back?: number; wide?: number; rough?: number; round?: number } = {}) {
    const back = o.back ?? 9;
    const wide = o.wide ?? 90;
    const round = o.round ?? 5;
    const line: [number, number][] = [[26, 0]];
    for (let i = 0; i <= 14; i++) {
      const a = ((i / 14) * Math.PI) / 2;
      line.push([-back + round - Math.sin(a) * round, round - Math.cos(a) * round]);
    }
    line.push([-back, 44]);
    return this.form(
      "Backdrop",
      new Form().net(1, line.length - 1, (u, v) => {
        const [z, y] = line[Math.round(v * (line.length - 1))] as [number, number];
        return [(u - 0.5) * wide, y, z];
      }),
      [this.paint("matte", "Backdrop", colour, { roughness: { v: o.rough ?? 0.95 } })],
      { more: { castShadow: false } },
      180,
    );
  }
  floor(colour: Hex, more: Partial<Material> = {}, y = 0) {
    return this.plane("Floor", [90, 60], this.paint("matte", "Floor", colour, more), {
      at: [0, y, 0],
      turn: [-90, 0, 0],
    });
  }
  wall(colour: Hex, z = 0, more: Partial<Material> = {}) {
    return this.plane("Wall", [90, 60], this.paint("matte", "Wall", colour, more), {
      at: [0, 10, z],
    });
  }
  /** Sunlight through a window: its bars lie as shadows over everything. */
  window(from: Vec3, to: Vec3, strength: number, colour: Hex = "#ffe9cc", bars = 4, gap = 2.6) {
    this.light("sun", "Sun", from, to, strength, colour);
    // Nearer to the sun than the camera, so that only the shadow is in the picture.
    const k = 1.35;
    const mid: Vec3 = [0, 1, 2].map(
      (i) => (from[i] as number) * k + (to[i] as number) * (1 - k),
    ) as Vec3;
    const board = this.paint("matte", "Window frame", "#777777");
    const holder = this.group("Window", { at: mid, turn: facing(from, to) });
    for (let i = 0; i < bars; i++)
      this.solid("box", "Bar", [16, 0.34, 0.1], board, {
        parent: holder,
        at: [0, (i - (bars - 1) / 2) * gap, 0],
      });
    for (const x of [-2.1, 2.1])
      this.solid("box", "Bar", [0.4, 16, 0.1], board, { parent: holder, at: [x, 0, 0] });
  }
  /** Leaves outside the picture whose shadow falls into it. */
  leaves(from: Vec3, to: Vec3, seed = 1) {
    const k = 1.35;
    const at: Vec3 = [0, 1, 2].map(
      (i) => (from[i] as number) * k + (to[i] as number) * (1 - k),
    ) as Vec3;
    const holder = this.group("Branch", { at, turn: facing(from, to) });
    const leaf = this.paint("matte", "Leaf", "#4d5b44");
    for (let i = 0; i < 9; i++) {
      const side = i % 2 ? 1 : -1;
      const t = (i - 4) / 4;
      const bend = Math.sin((i + seed) * 2.1) * 9;
      this.solid("sphere", "Leaf", [0.72, 3.1, 0.05], leaf, {
        parent: holder,
        at: [t * 3.4 + side * 0.4, t * 2.2 + side * 1.15, 0],
        turn: [0, 0, -side * 38 - 32 + bend],
      });
    }
    this.solid("cylinder", "Twig", [0.09, 9.4, 0.09], leaf, {
      parent: holder,
      turn: [0, 0, -57],
    });
  }
  soft(
    from: Vec3,
    to: Vec3,
    strength: number,
    colour: Hex = "#ffffff",
    size: [number, number] = [8, 8],
  ) {
    return this.light("area", "Softbox", from, to, strength, colour, { size: { v: size } });
  }
  view3(s: Shot) {
    return this.shoot({ lens: 60, ...s });
  }

  // ── things that appear in more than one ──────────────────────────────────

  /** 7.2 × 15 in the hand; here `h` units tall, its middle at 0. */
  phone(face: string, h: number, p: Place, body: Hex = "#1c1d20"): string {
    const w = h * 0.486;
    const t = h * 0.052;
    const holder = this.group("Phone", p);
    const metal = this.paint("steel", "Phone case", body, { roughness: { v: 0.32 } });
    const glass = this.paint("plastic", "Phone glass", "#08080a", { roughness: { v: 0.08 } });
    this.form("Case", new Form().slab(w, h, t, h * 0.078, t * 0.32, 14), [glass, metal], {
      parent: holder,
    });
    const rim = h * 0.0125;
    this.form(
      "Display",
      new Form().slab(w - rim * 2 - t * 0.2, h - rim * 2 - t * 0.2, 0.01, h * 0.064, 0, 14),
      [this.lit(face), glass],
      { parent: holder, at: [0, 0, t / 2 + APART] },
    );
    this.form(
      "Camera",
      new Form().slab(w * 0.26, h * 0.022, 0.012, h * 0.011, 0, 8),
      [glass, glass],
      { parent: holder, at: [0, h / 2 - rim - h * 0.028, t / 2 + APART * 2] },
    );
    for (const [y, long, side] of [
      [0.17, 0.05, -1],
      [0.09, 0.05, -1],
      [0.14, 0.09, 1],
    ] as const)
      this.solid(
        "box",
        "Button",
        [t * 0.16, h * long, t * 0.36],
        metal,
        { parent: holder, at: [(side * w) / 2, h * y, 0] },
        t * 0.06,
      );
    return holder;
  }
  /** A sheet of paper lying or hanging, hardly ever quite flat. */
  sheet(
    face: string,
    name: string,
    w: number,
    h: number,
    p: Place,
    creases: readonly Crease[] = [],
    more: Partial<Material> = {},
  ): string {
    const lift = creased(creases);
    // One surface only: its back is never seen, and would shine through this close to the front.
    const at = (u: number, v: number): P3 => {
      const [x, y] = [(u - 0.5) * w, (v - 0.5) * h];
      return [x, y, lift(x, y)];
    };
    return this.form(name, new Form().net(24, 32, at), [this.printed(face, name, more)], p, 180);
  }
  mug(colour: Hex, p: Place, high = 1.9): string {
    const holder = this.group("Cup", p);
    const glaze = this.paint("plastic", "Glaze", colour, { roughness: { v: 0.42 } });
    const coffee = this.paint("plastic", "Coffee", "#2a160c", { roughness: { v: 0.1 } });
    const r = high * 0.47;
    this.form(
      "Cup",
      new Form().turned([
        [0, 0],
        [r * 0.8, 0],
        [r * 0.93, high * 0.05],
        [r, high * 0.2],
        [r, high * 0.97],
        [r * 0.97, high],
        [r * 0.93, high * 0.98],
        [r * 0.92, high * 0.3],
        [r * 0.8, high * 0.12],
        [0, high * 0.1],
      ]),
      [glaze],
      { parent: holder },
      50,
    );
    this.solid("cylinder", "Coffee", [r * 1.86, 0.02, r * 1.86], coffee, {
      parent: holder,
      at: [0, high * 0.82, 0],
    });
    const ear = Array.from({ length: 19 }, (_, i): P3 => {
      const a = (i / 18) * Math.PI;
      return [r * 0.95 + Math.sin(a) * high * 0.3, high * 0.52 + Math.cos(a) * high * 0.29, 0];
    });
    this.form(
      "Handle",
      new Form().cord(ear, 0.16 * r, 0.1 * r + 0.05),
      [glaze],
      { parent: holder },
      70,
    );
    return holder;
  }
}

/** Turns something flat so that it faces along the way from `from` to `to`. */
function facing(from: Vec3, to: Vec3): Vec3 {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  const n = Math.hypot(...d) || 1;
  const deg = 180 / Math.PI;
  return [Math.asin(d[1] / n) * deg, Math.atan2(-d[0], -d[2]) * deg, 0];
}
