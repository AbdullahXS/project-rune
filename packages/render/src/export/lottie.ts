/**
 * A composition as a Lottie file: shapes, pictures, nulls and compositions inside compositions,
 * with their motion, masks and mattes. What Lottie players cannot show is listed, never faked.
 * Times are in frames and layers are listed top first, as the format wants them.
 */
import type {
  Animated,
  BezierPath,
  Composition,
  Keyframe,
  Layer,
  RuneDocument,
  Vec2,
} from "@rune/document";
import { colorAt, numberAt, pathAt, positionAt, resolveColor, vecAt } from "@rune/motion";
import { type Subpath, shapeOutline } from "../geometry.ts";
import { ExportError, type RenderAssets } from "../types.ts";

export interface LottieExport {
  json: string;
  /** What is not in the file, in words, with the layers concerned. */
  lost: string[];
}

type Json = Record<string, unknown>;

const BLEND: Record<string, number> = {
  normal: 0,
  multiply: 1,
  screen: 2,
  overlay: 3,
  darken: 4,
  lighten: 5,
  "color-dodge": 6,
  "color-burn": 7,
  "hard-light": 8,
  "soft-light": 9,
  difference: 10,
  exclusion: 11,
  hue: 12,
  saturation: 13,
  color: 14,
  luminosity: 15,
  add: 16,
};
const MATTE = { alpha: 1, "alpha-inverted": 2, luma: 3, "luma-inverted": 4 } as const;
const CAP = { butt: 1, round: 2, square: 3 } as const;
const JOIN = { miter: 1, round: 2, bevel: 3 } as const;

const NOT_SUPPORTED: Partial<Record<Layer["type"], string>> = {
  text: "Text (turn it into shapes, or export video)",
  vector: "Imported drawings",
  video: "Video footage",
  audio: "Sound",
  scene: "3D scenes",
  particles: "Particles",
  fluid: "Smoke and fluid",
  adjustment: "Adjustment layers",
};

const round = (n: number) => Math.round(n * 1000) / 1000;
const rounded = (v: readonly number[]) => v.map(round);
const fixed = (k: unknown): Json => ({ a: 0, k });

/** One Lottie value from one of ours: its keyframes where the curves mean the same, else sampled. */
function property<T>(
  value: Animated<T>,
  comp: { fps: number; duration: number },
  read: (t: number) => number[],
  options: { bake?: boolean; spatial?: boolean } = {},
): Json {
  const { keys } = value;
  if (!keys?.length) {
    const v = read(0);
    return fixed(v.length === 1 ? v[0] : v);
  }
  if (options.bake) {
    const first = Math.max(0, Math.floor((keys[0] as Keyframe<T>).t * comp.fps));
    const last = Math.ceil((keys.at(-1) as Keyframe<T>).t * comp.fps);
    const frames = [];
    for (let f = first; f <= Math.max(first, last); f++) {
      frames.push({ t: f, s: read(f / comp.fps), o: { x: [0], y: [0] }, i: { x: [1], y: [1] } });
    }
    return { a: 1, k: frames };
  }
  return {
    a: 1,
    k: keys.map((key, n) => {
      const next = keys[n + 1];
      const out = key.out ?? [0, 0];
      const into = next?.in ?? [1, 1];
      return {
        t: round(key.t * comp.fps),
        s: read(key.t),
        o: { x: [out[0]], y: [out[1]] },
        i: { x: [into[0]], y: [into[1]] },
        ...(key.hold && { h: 1 }),
        ...(options.spatial &&
          next &&
          (key.pathOut || next.pathIn) && {
            to: [...(key.pathOut ?? [0, 0]), 0],
            ti: [...(next.pathIn ?? [0, 0]), 0],
          }),
      };
    }),
  };
}

/** A Bézier outline: points with their handles relative to them. */
function bezier(path: Subpath): Json {
  const { segments, closed } = path;
  const count = segments.length;
  const points = closed ? count : count + 1;
  const v: number[][] = [];
  const i: number[][] = [];
  const o: number[][] = [];
  for (let n = 0; n < points; n++) {
    const after = segments[n % count];
    const before = segments[(n - 1 + count) % count];
    const at = (n < count ? after?.[0] : before?.[3]) as Vec2;
    v.push(rounded(at));
    o.push(
      after && (closed || n < count) ? rounded([after[1][0] - at[0], after[1][1] - at[1]]) : [0, 0],
    );
    i.push(
      before && (closed || n > 0) ? rounded([before[2][0] - at[0], before[2][1] - at[1]]) : [0, 0],
    );
  }
  return { c: closed, v, i, o };
}

const pathSubpathOf = (path: BezierPath) => shapeOutline({ shape: "path", path } as never);

function pathProperty(
  comp: Composition,
  keys: readonly { t: number }[] | undefined,
  at: (t: number) => Subpath,
): Json {
  if (!keys?.length) return fixed(bezier(at(0)));
  const first = Math.max(0, Math.floor((keys[0] as { t: number }).t * comp.fps));
  const last = Math.ceil((keys.at(-1) as { t: number }).t * comp.fps);
  const frames = [];
  for (let f = first; f <= Math.max(first, last); f++) {
    frames.push({
      t: f,
      s: [bezier(at(f / comp.fps))],
      o: { x: 0, y: 0 },
      i: { x: 1, y: 1 },
    });
  }
  return { a: 1, k: frames };
}

type ShapeLayer = Extract<Layer, { type: "shape" }>;

function shapeItems(doc: RuneDocument, comp: Composition, layer: ShapeLayer): Json[] {
  const p = layer.props;
  const num = (value: Animated<number>, scale = 1) =>
    property(value, comp, (t) => [round(numberAt(value, t) * scale)]);
  const colour = (value: Animated<unknown>) => {
    const at = (t: number) => colorAt(doc, value as never, t);
    return {
      c: property(value, comp, (t) => rounded(at(t).slice(0, 3)), { bake: true }),
      o: property(value, comp, (t) => [round(at(t)[3] * 100)], { bake: true }),
    };
  };
  const moves = (...values: (Animated<unknown> | undefined)[]) => {
    const keys = values.flatMap((v) => v?.keys ?? []).sort((a, b) => a.t - b.t);
    return keys.length ? keys : undefined;
  };

  let geometry: Json;
  if (p.shape === "rect" || p.shape === "ellipse") {
    const size = property(p.size, comp, (t) => rounded(vecAt(p.size, t).map(Math.abs)));
    geometry =
      p.shape === "rect"
        ? { ty: "rc", d: 1, p: fixed([0, 0]), s: size, r: num(p.radius) }
        : { ty: "el", d: 1, p: fixed([0, 0]), s: size };
  } else {
    const keys = moves(p.size, p.radius, p.points, p.inner, p.path);
    geometry = {
      ty: "sh",
      ks: pathProperty(comp, keys, (t) =>
        p.shape === "path"
          ? p.path
            ? pathSubpathOf(pathAt(p.path, t))
            : { segments: [], closed: false }
          : shapeOutline({
              shape: p.shape,
              size: vecAt(p.size, t),
              radius: numberAt(p.radius, t),
              points: numberAt(p.points, t),
              inner: numberAt(p.inner, t),
            } as never),
      ),
    };
  }
  const items: Json[] = [geometry];
  if (p.trim) {
    const offset = p.trim.offset;
    items.push({
      ty: "tm",
      s: num(p.trim.start, 100),
      e: num(p.trim.end, 100),
      o: num(offset, 360),
      m: 1,
    });
  }
  if (p.stroke) {
    items.push({
      ty: "st",
      ...colour(p.stroke),
      w: num(p.strokeWidth),
      lc: CAP[p.strokeCap ?? "butt"],
      lj: JOIN[p.strokeJoin ?? "miter"],
      ml: 10,
      ...(p.dash && {
        d: [
          { n: "d", v: num(p.dash.length) },
          { n: "g", v: num(p.dash.gap) },
          { n: "o", v: num(p.dash.offset) },
        ],
      }),
    });
  }
  if (p.fillGradient) {
    const { type, angle = 180, stops } = p.fillGradient;
    const sorted = [...stops].sort((a, b) => a.at - b.at);
    const colours = sorted.map((s) => [round(s.at / 100), ...rounded(resolveColor(doc, s.color))]);
    const flat = colours.flatMap((c) => c.slice(0, 4));
    if (colours.some((c) => (c[4] as number) < 1)) {
      flat.push(...colours.flatMap((c) => [c[0] as number, c[4] as number]));
    }
    // The line of a CSS gradient across the shape's box, as the preview draws it.
    const [w, h] = vecAt(p.size, 0).map(Math.abs) as [number, number];
    const a = (angle * Math.PI) / 180;
    const half = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
    const end = rounded([Math.sin(a) * half, -Math.cos(a) * half]);
    const radial = type === "radial";
    items.push({
      ty: "gf",
      t: radial ? 2 : 1,
      o: fixed(100),
      r: 1,
      s: fixed(radial ? [0, 0] : [-(end[0] as number), -(end[1] as number)]),
      e: fixed(radial ? [round(Math.hypot(w, h) / 2), 0] : end),
      g: { p: colours.length, k: fixed(flat) },
    });
  } else if (p.fill) {
    items.push({ ty: "fl", ...colour(p.fill), r: 1 });
  }
  items.push({
    ty: "tr",
    a: fixed([0, 0]),
    p: fixed([0, 0]),
    s: fixed([100, 100]),
    r: fixed(0),
    o: fixed(100),
  });
  return [{ ty: "gr", nm: layer.name, it: items }];
}

const toDataUrl = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${blob.type || "image/png"};base64,${btoa(binary)}`;
};

export async function exportLottie(request: {
  doc: RuneDocument;
  compositionId: string;
  assets: Pick<RenderAssets, "image">;
}): Promise<LottieExport> {
  const { doc } = request;
  const main = doc.compositions?.[request.compositionId];
  if (!main) throw new ExportError("missing", "This composition no longer exists.");
  const assets: Json[] = [];
  const losses = new Map<string, Set<string>>();
  const lose = (what: string, where: string) => {
    losses.set(what, (losses.get(what) ?? new Set()).add(where));
  };
  const made = new Map<string, string>();

  const picture = async (assetId: string): Promise<{ id: string; w: number; h: number } | null> => {
    const asset = doc.assets[assetId];
    if (asset?.kind !== "image") return null;
    const { width: w, height: h } = asset.storage;
    if (!made.has(assetId)) {
      const blob = await request.assets.image(assetId);
      if (!blob) return null;
      const id = `image_${made.size}`;
      made.set(assetId, id);
      assets.push({ id, w, h, u: "", p: await toDataUrl(blob), e: 1 });
    }
    return { id: made.get(assetId)!, w, h };
  };

  const inside = async (comp: Composition, path: readonly string[]): Promise<Json[]> => {
    const all = Object.values(comp.layers);
    const solo = all.some((l) => l.solo);
    const mattes = new Set(all.flatMap((l) => l.matte?.layerId ?? []));
    const shown = (l: Layer) => !l.hidden && !mattes.has(l.id) && (!solo || Boolean(l.solo));
    if (comp.motionBlur.enabled && all.some((l) => l.motionBlur)) lose("Motion blur", comp.name);

    // Where a layer's own origin is in Lottie: pictures and compositions start at a corner.
    const corner = (l: Layer | undefined): Vec2 => {
      if (l?.type === "image") {
        const asset = doc.assets[l.props.assetId];
        return asset?.kind === "image"
          ? [asset.storage.width / 2, asset.storage.height / 2]
          : [0, 0];
      }
      if (l?.type === "comp") {
        const sub = doc.compositions?.[l.props.compId];
        return sub ? [sub.width / 2, sub.height / 2] : [0, 0];
      }
      return [0, 0];
    };

    const index = new Map(comp.layerOrder.map((id, n) => [id, n + 1]));
    let spare = comp.layerOrder.length;

    const transform = (layer: Layer): Json => {
      const f = layer.transform;
      const [ax, ay] = corner(layer);
      const [px, py] = corner(layer.parentId ? comp.layers[layer.parentId] : undefined);
      const curved = f.position.keys?.some((k) => k.pathOut || k.pathIn);
      return {
        a: property(f.anchor, comp, (t) => {
          const [x, y] = vecAt(f.anchor, t);
          return [round(x + ax), round(y + ay), 0];
        }),
        p: property(
          f.position,
          comp,
          (t) => {
            const [x, y] = positionAt(f.position, t);
            return [round(x + px), round(y + py), 0];
          },
          { spatial: curved ?? false },
        ),
        s: property(f.scale, comp, (t) => {
          const [x, y] = vecAt(f.scale, t);
          return [round(x * 100), round(y * 100), 100];
        }),
        r: property(f.rotation, comp, (t) => [round(numberAt(f.rotation, t))]),
        o: property(f.opacity, comp, (t) => [round(numberAt(f.opacity, t) * 100)]),
      };
    };

    const convert = async (layer: Layer, ind: number): Promise<Json> => {
      const base: Json = {
        ddd: 0,
        ind,
        nm: layer.name,
        sr: 1,
        ks: transform(layer),
        ao: 0,
        ip: round(layer.start * comp.fps),
        op: round(layer.end * comp.fps),
        st: 0,
        bm: BLEND[layer.blend] ?? 0,
        ...(layer.parentId && { parent: index.get(layer.parentId) }),
      };
      if (!(layer.blend in BLEND)) lose(`The ${layer.blend} blend mode`, layer.name);
      if (layer.effects.length) lose("Effects", layer.name);

      const masks = layer.masks.filter((m) => m.mode !== "none");
      if (masks.length) {
        const [ax, ay] = corner(layer);
        base.hasMask = true;
        base.masksProperties = masks.map((mask) => {
          if (mask.feather.v || mask.feather.keys) lose("Soft mask edges", layer.name);
          if (mask.expansion.v || mask.expansion.keys) lose("Mask expansion", layer.name);
          return {
            inv: Boolean(mask.inverted),
            mode: mask.mode[0],
            pt: pathProperty(comp, mask.path.keys, (t) => {
              const outline = pathSubpathOf(pathAt(mask.path, t));
              return {
                closed: outline.closed,
                segments: outline.segments.map(
                  (s) =>
                    s.map(([x, y]) => [x + ax, y + ay]) as unknown as Subpath["segments"][number],
                ),
              };
            }),
            o: property(mask.opacity, comp, (t) => [round(numberAt(mask.opacity, t) * 100)]),
            x: fixed(0),
          };
        });
      }

      if (layer.type === "shape") {
        const p = layer.props;
        if (p.wiggle) lose("Wiggling outlines", layer.name);
        if (p.repeat) lose("Repeated copies", layer.name);
        if (p.fillGradient?.type === ("conic" as string)) lose("Conic gradients", layer.name);
        return { ...base, ty: 4, shapes: shapeItems(doc, comp, layer) };
      }
      if (layer.type === "image") {
        const found = await picture(layer.props.assetId);
        if (found) return { ...base, ty: 2, refId: found.id };
        lose("Pictures that are not on this device", layer.name);
      } else if (layer.type === "comp") {
        const sub = doc.compositions?.[layer.props.compId];
        if (sub && !path.includes(sub.id)) {
          if (layer.props.speed !== 1 || layer.props.time)
            lose("Changed speed of a composition", layer.name);
          if (sub.fps !== comp.fps) lose("A different frame rate inside", layer.name);
          const id = `comp_${sub.id}`;
          if (!made.has(id)) {
            made.set(id, id);
            assets.push({ id, fr: sub.fps, layers: await inside(sub, [...path, sub.id]) });
          }
          // `offset` is where in the composition this layer begins to play.
          const st = (layer.start - layer.props.offset) * comp.fps;
          return { ...base, ty: 0, refId: id, w: sub.width, h: sub.height, st: round(st) };
        }
      } else if (layer.type !== "null") {
        lose(NOT_SUPPORTED[layer.type] ?? layer.type, layer.name);
      }
      // A layer that cannot be shown still moves what follows it.
      return { ...base, ty: 3 };
    };

    const out: Json[] = [];
    for (const id of [...comp.layerOrder].reverse()) {
      const layer = comp.layers[id];
      if (!layer) continue;
      const followed = all.some((l) => l.parentId === id && shown(l));
      if (!shown(layer)) {
        if (!followed) continue;
        out.push({
          ddd: 0,
          ty: 3,
          ind: index.get(id),
          nm: layer.name,
          sr: 1,
          ks: transform(layer),
          ip: 0,
          op: round(comp.duration * comp.fps),
          st: 0,
        });
        continue;
      }
      const drawn = await convert(layer, index.get(id)!);
      const matte = layer.matte && comp.layers[layer.matte.layerId];
      if (matte && layer.matte && drawn.ty !== 3) {
        // The matte sits directly above what it cuts.
        out.push({ ...(await convert(matte, ++spare)), td: 1 });
        drawn.tt = MATTE[layer.matte.mode];
      }
      out.push(drawn);
    }
    return out;
  };

  const layers = await inside(main, [main.id]);
  const background = resolveColor(doc, main.background);
  if (background[3] > 0) {
    const hex = background
      .slice(0, 3)
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
    layers.push({
      ddd: 0,
      ty: 1,
      ind: 100_000,
      nm: "Background",
      sr: 1,
      ks: {
        a: fixed([0, 0, 0]),
        p: fixed([0, 0, 0]),
        s: fixed([100, 100, 100]),
        r: fixed(0),
        o: fixed(round(background[3] * 100)),
      },
      ip: 0,
      op: round(main.duration * main.fps),
      st: 0,
      sw: main.width,
      sh: main.height,
      sc: `#${hex}`,
    });
  }
  const json = JSON.stringify({
    v: "5.9.0",
    fr: main.fps,
    ip: 0,
    op: round(main.duration * main.fps),
    w: main.width,
    h: main.height,
    nm: main.name,
    ddd: 0,
    assets,
    layers,
  });
  const lost = [...losses].map(([what, where]) => `${what}: ${[...where].slice(0, 6).join(", ")}`);
  return { json, lost };
}
