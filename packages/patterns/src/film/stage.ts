/** Builds 3D scenes for films and mock-ups: things in their own unit, the camera finds its distance. */
import {
  createLayer,
  createMaterial,
  createScene,
  createSceneObject,
  type IdFactory,
  type Layer,
  type Material,
  type MaterialLook,
  type Operation,
  type Scene,
  type SceneObject,
  type SceneObjectOf,
  type Vec3,
} from "@rune/document";
import { type Art, artAsset, type Ink } from "../art.ts";
import { token } from "../scene.ts";

export type Ease = [number, number];
export type Keys<T> = { v: T; keys: { t: number; v: T; out?: Ease; in?: Ease }[] };
type Shape = SceneObjectOf<"shape">["shape"];
type Shade = Ink | `#${string}`;
export const shade = (c: Shade) => (c.startsWith("#") ? c : token(c as Ink)) as never;

const DEG = Math.PI / 180;
/** From value to value, each step softly; `[seconds, value]`. */
export function path<T>(...steps: [number, T][]): Keys<T> {
  return {
    v: steps[0]?.[1] as T,
    keys: steps.map(([t, v], i) => ({
      t,
      v,
      ...(i < steps.length - 1 && { out: [0.45, 0] as Ease }),
      ...(i > 0 && { in: [0.3, 1] as Ease }),
    })),
  };
}
/** Evenly from the first to the second value over the whole film, for loops and slow drives. */
export const even = <T>(seconds: number, from: T, to: T): Keys<T> => ({
  v: from,
  keys: [
    { t: 0, v: from },
    { t: seconds, v: to },
  ],
});

/** Turns that make something that looks along its own -z at `from` face `to`. */
export function aim(from: Vec3, to: Vec3): Vec3 {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  const n = Math.hypot(...d) || 1;
  const flat = Math.hypot(d[0], d[2]) / n;
  return [Math.asin(d[1] / n) / DEG, flat < 1e-6 ? 0 : Math.atan2(-d[0], -d[2]) / DEG, 0];
}

export interface Place {
  at?: Vec3 | Keys<Vec3>;
  turn?: Vec3 | Keys<Vec3>;
  scale?: Vec3 | Keys<Vec3>;
  parent?: string;
  /** Anything else the object understands. */
  more?: Record<string, unknown>;
}
const anim = <T>(v: T | Keys<T> | undefined, fallback: T) =>
  v === undefined
    ? { v: fallback }
    : typeof v === "object" && v && !Array.isArray(v)
      ? v
      : { v: v as T };

export interface Shot {
  /** What the picture has to hold, in scene units: width and height around `to`. */
  holds: readonly [number, number];
  to?: Vec3;
  /** Degrees around and above the middle. */
  around?: number;
  above?: number;
  lens?: number;
  /** Degrees the camera travels around during the film, or how much nearer it comes (share). */
  travel?: number;
  nearer?: number;
  /** The camera is at its end after this many seconds; left out: the whole film. */
  seconds?: number;
  blur?: number;
}

/**
 * One unit of a builder in millimetres, the unit of a scene. Lamps lose strength over distance and
 * lenses blur by real sizes, and what is added by hand later is measured in the same way.
 */
const UNIT = 100;
/** Everything in a scene `k` times as large; what stands in a group is measured within it. */
function enlarge(scene: Scene, k: number): void {
  type Value = number | number[];
  const times = (v: Value): Value => (typeof v === "number" ? v * k : v.map((n) => n * k));
  const grow = (part: unknown) => {
    const a = part as { v: Value; keys?: { v: Value }[] } | undefined;
    if (!a) return part;
    return {
      ...a,
      v: times(a.v),
      ...(a.keys && { keys: a.keys.map((key) => ({ ...key, v: times(key.v) })) }),
    };
  };
  const sizes = (o: Record<string, unknown>, names: readonly string[]) => {
    for (const name of names) if (o[name] !== undefined) o[name] = grow(o[name]);
  };
  for (const object of Object.values(scene.objects)) {
    const o = object as unknown as Record<string, unknown>;
    sizes(o, ["position"]);
    // Drawings and meshes have a measure of their own.
    if (object.type === "vector" || object.type === "mesh") sizes(o, ["scale"]);
    else sizes(o, ["size", "radius", "depth"]);
    if (object.type === "text" && object.bevel)
      o.bevel = { ...object.bevel, size: grow(object.bevel.size) };
    const copies = o.copies as Record<string, unknown> | undefined;
    if (copies) {
      const more = { ...copies };
      sizes(more, ["gap", "radius", "box"]);
      o.copies = more;
    }
  }
  if (scene.ground) scene.ground = { ...scene.ground, y: grow(scene.ground.y) as never };
}

export class Stage {
  readonly scene: Scene;
  readonly ops: Operation[] = [];
  private camera = "";
  readonly view: { width: number; height: number; duration: number };
  readonly ids: IdFactory;

  constructor(
    view: { width: number; height: number; duration: number },
    ids: IdFactory,
    set: Parameters<typeof createScene>[0] = {},
  ) {
    this.view = view;
    this.ids = ids;
    this.scene = createScene(set, ids);
  }

  paint(look: MaterialLook, name: string, colour?: Shade, more: Partial<Material> = {}): string {
    const made = createMaterial(
      look,
      { name, ...(colour && { color: { v: shade(colour) } }), ...more },
      this.ids,
    );
    this.scene.materials[made.id] = made;
    return made.id;
  }

  put(object: SceneObject): string {
    this.scene.objects[object.id] = object;
    this.scene.objectOrder.push(object.id);
    return object.id;
  }

  private base(name: string, p: Place) {
    return {
      name,
      position: anim(p.at, [0, 0, 0] as Vec3) as never,
      rotation: anim(p.turn, [0, 0, 0] as Vec3) as never,
      scale: anim(p.scale, [1, 1, 1] as Vec3) as never,
      ...(p.parent && { parentId: p.parent }),
      ...p.more,
    };
  }

  group(name: string, p: Place = {}): string {
    return this.put(createSceneObject("group", this.base(name, p), this.ids));
  }
  solid(
    shape: Shape,
    name: string,
    size: Vec3,
    material: string,
    p: Place = {},
    radius = 0,
  ): string {
    return this.put(
      createSceneObject(
        "shape",
        {
          shape,
          size: { v: size },
          radius: { v: radius },
          material,
          castShadow: true,
          receiveShadow: true,
          ...this.base(name, p),
        },
        this.ids,
      ),
    );
  }
  plane(name: string, size: readonly [number, number], material: string, p: Place = {}): string {
    return this.put(
      createSceneObject(
        "plane",
        {
          size: { v: [...size] as [number, number] },
          material,
          bothSides: true,
          receiveShadow: true,
          ...this.base(name, p),
        },
        this.ids,
      ),
    );
  }
  text(
    name: string,
    text: string,
    size: number,
    depth: number,
    faces: SceneObjectOf<"text">["materials"],
    p: Place = {},
  ): string {
    return this.put(
      createSceneObject(
        "text",
        {
          text,
          size: { v: size },
          depth: { v: depth },
          bevel: {
            size: { v: Math.min(depth * 0.12, size * 0.02) },
            profile: "round",
            segments: 5,
          },
          materials: faces,
          castShadow: true,
          ...this.base(name, p),
        },
        this.ids,
      ),
    );
  }
  /** A drawing with thickness, `width` units across. */
  drawing(art: Art, width: number, depth: number, front: string, p: Place = {}): string {
    const asset = artAsset(art, this.ids);
    this.ops.push({ type: "asset.add", params: { asset } });
    const k = width / art.width;
    return this.put(
      createSceneObject(
        "vector",
        {
          assetId: asset.id,
          depth: { v: depth / k },
          bevel: {
            size: { v: Math.min(depth * 0.2, width * 0.006) / k },
            profile: "round",
            segments: 4,
          },
          materials: { front },
          castShadow: true,
          ...this.base(art.name, { ...p, scale: p.scale ?? [k, k, k] }),
        },
        this.ids,
      ),
    );
  }
  light(
    kind: SceneObjectOf<"light">["light"],
    name: string,
    from: Vec3,
    to: Vec3,
    intensity: number | Keys<number>,
    colour: Shade = "#ffffff",
    more: Record<string, unknown> = {},
  ): string {
    return this.put(
      createSceneObject(
        "light",
        {
          light: kind,
          name,
          position: { v: from },
          rotation: { v: aim(from, to) },
          intensity: anim(intensity, 1) as never,
          color: { v: shade(colour) },
          castShadow: true,
          ...more,
        },
        this.ids,
      ),
    );
  }

  /** Far enough away that everything named is in the picture, in every format. */
  shoot(s: Shot): string {
    const lens = s.lens ?? 50;
    const half = 18 / lens;
    const tall = half * (this.view.height / this.view.width);
    const far = Math.max(s.holds[0] / (2 * half), s.holds[1] / (2 * tall));
    const to = s.to ?? [0, 0, 0];
    const stand = (around: number, distance: number): Vec3 => {
      const a = around * DEG;
      const e = (s.above ?? 8) * DEG;
      return [
        to[0] + Math.sin(a) * Math.cos(e) * distance,
        to[1] + Math.sin(e) * distance,
        to[2] + Math.cos(a) * Math.cos(e) * distance,
      ];
    };
    const target = this.group("What the camera looks at", { at: to });
    const start = s.around ?? 0;
    const end = s.seconds ?? this.view.duration;
    const moves = s.travel || s.nearer;
    // A turn is drawn as a few points on the circle, not as a line through the middle.
    const steps = s.travel ? Math.max(2, Math.ceil(Math.abs(s.travel) / 15)) : 1;
    const eased = (x: number) => x * x * (3 - 2 * x);
    const keys = Array.from({ length: steps + 1 }, (_, i) => {
      const k = i / steps;
      const x = Math.abs(s.travel ?? 0) >= 360 ? k : eased(k);
      return { t: k * end, v: stand(start + (s.travel ?? 0) * x, far * (1 - (s.nearer ?? 0) * x)) };
    });
    const first = stand(start, far);
    this.camera = this.put(
      createSceneObject(
        "camera",
        {
          lens: { v: lens },
          targetId: target,
          position: (moves ? { v: first, keys } : { v: first }) as never,
          ...(s.blur && {
            blur: { fStop: { v: s.blur }, focus: { kind: "object", objectId: target } },
          }),
        },
        this.ids,
      ),
    );
    return this.camera;
  }

  /** The scene and the layer that shows it. */
  layer(comp: Parameters<typeof createLayer>[0], name: string): { layer: Layer; ops: Operation[] } {
    const layer = createLayer(comp, "scene", {
      ids: this.ids,
      name,
      props: {
        sceneId: this.scene.id,
        cameraId: this.camera,
        width: this.view.width,
        height: this.view.height,
        offset: 0,
        speed: 1,
      },
    }) as unknown as Layer;
    enlarge(this.scene, UNIT);
    return { layer, ops: [...this.ops, { type: "scene.add", params: { scene: this.scene } }] };
  }
}
