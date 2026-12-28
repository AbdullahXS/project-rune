/**
 * Descriptions of a sheet in the two layouts game engines read: frames by name (Phaser, PixiJS,
 * TexturePacker "JSON Hash") and frames in a list ("JSON Array"). Aseprite writes the same two,
 * with a duration for each frame and named animations, and so does this.
 */
import { LIMITS, type Rect } from "./pixels.ts";

export type SheetStyle = "names" | "list";
export interface Listed {
  name: string;
  /** Milliseconds. */
  duration: number;
  /** Place on the sheet; `w` and `h` as the frame stands, also when it lies turned there. */
  rect: Rect;
  turned: boolean;
  /** Where the kept part sits in the whole frame. */
  inside: { x: number; y: number };
  size: { w: number; h: number };
}
export interface Animation {
  name: string;
  from: number;
  to: number;
}
export interface Description {
  image: string;
  size: { w: number; h: number };
  frames: Listed[];
  animations: Animation[];
}

export function describeSheet(d: Description, style: SheetStyle, scale = 1): string {
  // Names are keys, so they have to differ.
  const used = new Set<string>();
  const names = d.frames.map(({ name }) => {
    let out = name;
    for (let i = 2; used.has(out); i++) out = `${name} ${i}`;
    used.add(out);
    return out;
  });
  const entry = (f: Listed) => ({
    frame: f.rect,
    rotated: f.turned,
    trimmed: f.size.w !== f.rect.w || f.size.h !== f.rect.h,
    spriteSourceSize: { ...f.inside, w: f.rect.w, h: f.rect.h },
    sourceSize: f.size,
    duration: f.duration,
  });
  const frames =
    style === "list"
      ? d.frames.map((f, i) => ({ filename: names[i], ...entry(f) }))
      : Object.fromEntries(d.frames.map((f, i) => [names[i], entry(f)]));
  const meta = {
    app: "Rune",
    version: "1.0",
    image: d.image,
    format: "RGBA8888",
    size: d.size,
    scale: String(scale),
    frameTags: d.animations.map((a) => ({ ...a, direction: "forward" })),
  };
  return `${JSON.stringify({ frames, meta }, null, 2)}\n`;
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const whole = (v: unknown, least = 0): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= least && v <= 32768 ? Math.round(v) : null;

/** Reads either layout. The text comes from a file, so every number is checked. */
export function readSheet(text: string): Description {
  if (text.length > LIMITS.json) throw new Error("The description is too large.");
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("The description is not valid JSON.");
  }
  if (!isObject(raw)) throw new Error("The file does not describe a sprite sheet.");
  // TexturePacker for Phaser 3 puts everything one level deeper.
  const top = Array.isArray(raw.textures) && isObject(raw.textures[0]) ? raw.textures[0] : raw;
  const { frames } = top;
  const list: [string, unknown][] = Array.isArray(frames)
    ? frames.map((f, i) => [
        isObject(f) && typeof f.filename === "string" ? f.filename : `frame ${i + 1}`,
        f,
      ])
    : isObject(frames)
      ? Object.entries(frames)
      : [];
  if (list.length === 0) throw new Error("The file does not describe a sprite sheet.");
  if (list.length > LIMITS.frames) {
    throw new Error(`A sheet can have ${LIMITS.frames} frames at most.`);
  }
  const read = list.map(([name, f]): Listed => {
    const bad = () => new Error(`"${name.slice(0, 60)}" has no valid place on the sheet.`);
    if (!isObject(f) || !isObject(f.frame)) throw bad();
    const [x, y] = [whole(f.frame.x), whole(f.frame.y)];
    const [w, h] = [whole(f.frame.w, 1), whole(f.frame.h, 1)];
    if (x === null || y === null || w === null || h === null) throw bad();
    const source = isObject(f.sourceSize) ? f.sourceSize : {};
    const kept = isObject(f.spriteSourceSize) ? f.spriteSourceSize : {};
    const inside = { x: whole(kept.x) ?? 0, y: whole(kept.y) ?? 0 };
    const time = typeof f.duration === "number" && f.duration > 0 ? f.duration : 100;
    return {
      name: name.slice(0, 120) || "frame",
      duration: Math.min(60000, Math.max(1, Math.round(time))),
      rect: { x, y, w, h },
      turned: f.rotated === true,
      inside,
      // Never smaller than the part it has to hold.
      size: {
        w: Math.max(whole(source.w, 1) ?? w, inside.x + w),
        h: Math.max(whole(source.h, 1) ?? h, inside.y + h),
      },
    };
  });
  const meta = isObject(raw.meta) ? raw.meta : {};
  const size = isObject(meta.size) ? meta.size : isObject(top.size) ? top.size : {};
  const image = typeof meta.image === "string" ? meta.image : top.image;
  const tags = Array.isArray(meta.frameTags) ? meta.frameTags.slice(0, 500) : [];
  const last = read.length - 1;
  return {
    image: typeof image === "string" ? image.slice(0, 200) : "",
    size: { w: whole(size.w) ?? 0, h: whole(size.h) ?? 0 },
    frames: read,
    animations: tags.flatMap((t): Animation[] => {
      if (!isObject(t) || typeof t.name !== "string") return [];
      const [from, to] = [whole(t.from), whole(t.to)];
      if (from === null || to === null || from > to || to > last) return [];
      return [{ name: t.name.slice(0, 120) || "all", from, to }];
    }),
  };
}
