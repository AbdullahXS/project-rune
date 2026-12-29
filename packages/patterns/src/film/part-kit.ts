/** What a part of a film is, and how it takes on the look and the size of the film it goes into. */
import type {
  Composition,
  IdFactory,
  Layer,
  Material,
  Operation,
  SceneObject,
  VisualDNA,
} from "@rune/document";
import type { FontChoice } from "@rune/presets";
import type { Colors, Theme } from "../theme.ts";
import { modeOf } from "../theme.ts";
import { Reel } from "./reel.ts";
import { Stage } from "./stage.ts";

type Kind = "video" | "motion" | "three-d";
interface About {
  id: string;
  name: string;
  group: string;
  words: string;
  suits: readonly Kind[];
}
/** Layers over whatever the film already shows. */
export interface LayerPart extends About {
  seconds: number;
  build(r: Reel): void;
}
/** Things for a scene: `wide` units across, standing on the ground at 0. */
export interface ScenePart extends About {
  wide: number;
  /** Units high, to frame it. */
  tall: number;
  /** Seconds of movement; it is still without them. */
  seconds?: number;
  build(s: Stage, root: string): void;
}

const ROLE: Record<keyof Colors | "pop", string> = {
  bg: "bg",
  surface: "surface",
  text: "text",
  muted: "muted",
  accent: "accent",
  onAccent: "on-accent",
  border: "border",
  pop: "other",
};
const PLAIN: Colors & { pop: string } = {
  bg: "#ffffff",
  surface: "#f2f2f0",
  text: "#111111",
  muted: "#666666",
  accent: "#d9432f",
  onAccent: "#ffffff",
  border: "#d8d8d4",
  pop: "#f0b429",
};

/** Key of the project's own token for one of our names, if it has one. */
function colourKey(dna: VisualDNA, name: keyof typeof ROLE): string | undefined {
  if (Object.hasOwn(dna.color, name)) return name;
  if (name === "pop") return undefined;
  return Object.entries(dna.color).find(([, c]) => c.role === ROLE[name])?.[0];
}
const fontKey = (dna: VisualDNA, name: string) =>
  Object.hasOwn(dna.font, name) ? name : Object.keys(dna.font)[0];

/** The look of a project as the builders want it. */
export function themeOf(dna: VisualDNA): Theme {
  const accent = colourKey(dna, "accent");
  const colours = Object.fromEntries(
    Object.keys(PLAIN).map((name) => {
      const key = colourKey(dna, name as keyof typeof ROLE);
      const own = key && dna.color[key]?.value;
      // Without a second colour of its own, the project's first one is used again.
      const fallback = name === "pop" && accent ? dna.color[accent]?.value : undefined;
      return [name, own || fallback || PLAIN[name as keyof typeof PLAIN]];
    }),
  ) as Theme["colors"];
  const font = (name: string): FontChoice => {
    const own = dna.font[fontKey(dna, name) ?? ""];
    return {
      family: own?.family ?? "sans-serif",
      weights: own?.weights.length ? [...own.weights] : [400, 700],
      fallback: own?.fallback ?? "sans-serif",
    } as FontChoice;
  };
  return {
    mode: modeOf(colours),
    colors: colours,
    fonts: { display: font("display"), body: font("body"), mono: font("mono") },
    radius: 12,
  };
}

/** Names of tokens become those the project has; a colour it lacks becomes a plain colour. */
export function bind<T>(value: T, dna: VisualDNA, theme: Theme): T {
  const visit = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(visit);
    if (typeof v !== "object" || v === null) return v;
    const token = (v as { token?: unknown }).token;
    if (typeof token === "string") {
      const [group, name = ""] = token.split(".");
      if (group === "color") {
        const key = colourKey(dna, name as keyof typeof ROLE);
        return key ? { token: `color.${key}` } : theme.colors[name as keyof Colors];
      }
      if (group === "font") return { token: `font.${fontKey(dna, name)}` };
      return v;
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, visit(x)]));
  };
  return visit(value) as T;
}

/** Every key `by` seconds later. */
function shifted<T>(value: T, by: number, frame: (t: number) => number): T {
  const visit = (v: unknown, inKeys = false): unknown => {
    if (Array.isArray(v)) return v.map((x) => visit(x, inKeys));
    if (typeof v !== "object" || v === null) return v;
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) =>
        inKeys && k === "t" && typeof x === "number"
          ? [k, frame(x + by)]
          : [k, visit(x, k === "keys")],
      ),
    );
  };
  return visit(value) as T;
}

/**
 * The layers of a part for this film, from `at` seconds on. Never longer than the film: what does
 * not fit any more begins earlier.
 */
export function placeLayers(
  part: LayerPart,
  dna: VisualDNA,
  comp: Pick<Composition, "width" | "height" | "fps" | "duration">,
  at: number,
  ids: IdFactory,
): { ops: Operation[]; layers: Layer[] } {
  const theme = themeOf(dna);
  const seconds = Math.min(part.seconds, comp.duration);
  const { width, height, fps } = comp;
  const reel = new Reel(theme, { name: part.name, width, height, fps, seconds, ids });
  part.build(reel);
  const made = reel.made();
  const start = Math.max(0, Math.min(at, comp.duration - seconds));
  const frame = (t: number) => Math.round(t * fps) / fps;
  // Longer than the film: cut off with it.
  const layers = made.layers
    .filter((l) => l.start < seconds - 0.5 / fps)
    .map((l) => ({
      ...shifted(l, start, frame),
      start: frame(l.start + start),
      end: frame(Math.min(l.end, seconds) + start),
    }));
  return bind({ ops: made.ops, layers }, dna, theme);
}

/** The objects of a part for a scene, in one group that is `width` units of that scene across. */
export function placeObjects(
  part: ScenePart,
  dna: VisualDNA,
  room: { width: number; height: number; duration: number },
  /** `start`: seconds of the scene when it begins to move. */
  to: { width: number; at: readonly [number, number, number]; start?: number },
  ids: IdFactory,
): { ops: Operation[]; objects: SceneObject[]; materials: Material[]; root: string } {
  const theme = themeOf(dna);
  const stage = new Stage({ ...room, duration: Math.min(room.duration, part.seconds ?? 6) }, ids);
  const k = to.width / part.wide;
  const root = stage.group(part.name, { at: [...to.at], scale: [k, k, k] });
  part.build(stage, root);
  const { scene, ops } = stage;
  const objects = scene.objectOrder.map((id) =>
    shifted(scene.objects[id] as SceneObject, to.start ?? 0, (t) => Math.round(t * 1e4) / 1e4),
  );
  return {
    ...bind({ ops: [...ops], objects, materials: Object.values(scene.materials) }, dna, theme),
    root,
  };
}
