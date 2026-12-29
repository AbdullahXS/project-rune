/** Builds a composition from cues: what appears, where, when and how it arrives. */
import {
  type BezierPath,
  type Composition,
  commit,
  createComposition,
  createDocument,
  createId,
  createLayer,
  createTextAnimator,
  type IdFactory,
  type Layer,
  type LayerProps,
  type LayerTransform,
  type Operation,
  type RuneDocument,
  type Vec2,
} from "@rune/document";
import { type Art, artAsset, type Ink } from "../art.ts";
import { lineWidth } from "../measure.ts";
import { pictureAsset } from "../picture-asset.ts";
import { PICTURES, type PictureKey } from "../pictures.ts";
import { token } from "../scene.ts";
import { buildDNA, nearestWeight, type Theme } from "../theme.ts";
import type { Stage } from "./stage.ts";

export interface FilmSettings {
  name: string;
  width: number;
  height: number;
  fps: number;
  seconds: number;
  ids?: IdFactory | undefined;
  now?: string | undefined;
}

/** How something arrives. `push` moves slowly closer for as long as it is seen. */
export type Move = "cut" | "fade" | "up" | "left" | "grow" | "wipe" | "push";
export interface Cue {
  name: string;
  in: number;
  /** Left out: stays to the end. */
  out?: number;
  move?: Move;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Key<T> = { t: number; v: T; out?: [number, number]; in?: [number, number] };
const LEAVE = 0.3;

/** From one value to another, quick at first and settling at the end. */
export const settle = <T>(t0: number, a: T, t1: number, b: T): { v: T; keys: Key<T>[] } => ({
  v: b,
  keys: [
    { t: t0, v: a, out: [0.16, 1] },
    { t: t1, v: b, in: [0.3, 1] },
  ],
});
export const steady = <T>(t0: number, a: T, t1: number, b: T): { v: T; keys: Key<T>[] } => ({
  v: b,
  keys: [
    { t: t0, v: a },
    { t: t1, v: b },
  ],
});

/** Points become one smooth line through all of them. */
export function curve(points: readonly Vec2[], closed = false): BezierPath {
  const n = points.length;
  const at = (i: number): Vec2 =>
    points[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))] as Vec2;
  return {
    closed,
    points: points.map((p, i) => {
      const [ax, ay] = at(i - 1);
      const [bx, by] = at(i + 1);
      const h: Vec2 = [(bx - ax) / 6, (by - ay) / 6];
      return { p, i: [-h[0], -h[1]] as Vec2, o: h };
    }),
  };
}
/** Straight from point to point. */
export const corners = (points: readonly Vec2[], closed = false): BezierPath => ({
  closed,
  points: points.map((p) => ({ p })),
});

/** The same going round and round: a whole number of turns until the end. */
export const loops = <T>(seconds: number, times: number, values: readonly T[]) => {
  const steps = times * values.length;
  return {
    v: values[0] as T,
    keys: Array.from({ length: steps + 1 }, (_, i) => ({
      t: (i / steps) * seconds,
      v: values[i % values.length] as T,
      out: [0.4, 0] as [number, number],
      in: [0.6, 1] as [number, number],
    })),
  };
};

export interface PictureOptions {
  /** Point of the picture that is kept in the middle, 0 to 1. */
  focus?: Vec2;
  /** Zoom at the start and at the end; 1 just fills the box. */
  zoom?: Vec2;
}

export class Reel {
  readonly comp: Composition;
  readonly W: number;
  readonly H: number;
  /** One hundredth of the shorter side. */
  readonly u: number;
  readonly theme: Theme;
  readonly ids: IdFactory;
  private readonly settings: FilmSettings;
  private readonly ops: Operation[] = [];
  private readonly layers: Layer[] = [];
  private readonly pictures = new Map<PictureKey, string>();

  constructor(theme: Theme, settings: FilmSettings, background: Ink = "bg") {
    this.theme = theme;
    this.settings = settings;
    this.ids = settings.ids ?? createId;
    this.W = settings.width;
    this.H = settings.height;
    this.u = Math.min(this.W, this.H) / 100;
    this.comp = createComposition({
      ids: this.ids,
      name: "Film",
      width: settings.width,
      height: settings.height,
      fps: settings.fps,
      duration: settings.seconds,
      background: token(background),
    });
  }

  frame(t: number): number {
    return Math.round(t * this.comp.fps) / this.comp.fps;
  }

  /** `anchor` is the point that stays put while something grows, from its centre. */
  private motion(cue: Cue, at: Vec2, scale: Vec2, anchor: Vec2 = [0, 0]): Partial<LayerTransform> {
    const start = this.frame(cue.in);
    const end = this.frame(cue.out ?? this.comp.duration);
    const move = cue.move ?? "up";
    const there = this.frame(Math.min(end, start + 0.6));
    const away = Math.min(this.W, this.H) * 0.06;
    const from: Vec2 | null =
      move === "up" ? [at[0], at[1] + away] : move === "left" ? [at[0] + away * 2, at[1]] : null;
    const small: Vec2 | null =
      move === "grow"
        ? [scale[0] * 0.4, scale[1] * 0.4]
        : move === "wipe"
          ? [0.001, scale[1]]
          : null;
    const plain = move === "cut" || move === "push";
    const quiet = plain || move === "wipe";
    const opacity: Key<number>[] = quiet
      ? []
      : [
          { t: start, v: 0 },
          { t: this.frame(start + 0.3), v: 1 },
        ];
    if (cue.out !== undefined && !plain && end - start > LEAVE + 0.4) {
      if (!opacity.length) opacity.push({ t: start, v: 1 });
      opacity.push({ t: this.frame(end - LEAVE), v: 1 }, { t: end, v: 0 });
    }
    return {
      anchor: { v: anchor },
      position: from ? settle(start, from, there, at) : { v: at },
      scale: small
        ? settle(start, small, there, scale)
        : move === "push"
          ? steady(start, scale, end, [scale[0] * 1.12, scale[1] * 1.12])
          : { v: scale },
      ...(opacity.length && { opacity: { v: 1, keys: opacity } }),
    };
  }

  add<T extends "shape" | "text" | "vector" | "image" | "particles" | "adjustment" | "null">(
    type: T,
    cue: Cue,
    props: Partial<LayerProps<T>>,
    transform: Partial<LayerTransform> = {},
    more: Partial<
      Pick<Layer, "blend" | "effects" | "matte" | "parentId" | "transitionIn" | "motionBlur">
    > = {},
  ): string {
    const layer = createLayer(this.comp, type, {
      ids: this.ids,
      name: cue.name,
      start: this.frame(cue.in),
      end: this.frame(cue.out ?? this.comp.duration),
      props,
      transform,
      ...more,
    } as never) as unknown as Layer;
    this.layers.push(layer);
    return layer.id;
  }

  block(cue: Cue, ink: Ink, b: Box, radius = 0, opacity = 1): void {
    const wipe = cue.move === "wipe";
    const middle = b.y + b.h / 2;
    const motion = this.motion(
      { move: "cut", ...cue },
      [wipe ? b.x : b.x + b.w / 2, middle],
      [1, 1],
      wipe ? [-b.w / 2, 0] : [0, 0],
    );
    this.add(
      "shape",
      cue,
      { size: { v: [b.w, b.h] }, radius: { v: radius }, fill: { v: token(ink) } },
      { ...motion, ...(opacity < 1 && !motion.opacity && { opacity: { v: opacity } }) },
    );
  }

  /** One line; `at` is its top left corner, or its top centre. */
  line(
    cue: Cue,
    text: string,
    at: Vec2,
    o: { size: number; ink?: Ink; weight?: number; centre?: boolean; font?: "display" | "body" },
  ): void {
    const font = o.font ?? "display";
    this.add(
      "text",
      cue,
      {
        text,
        font: { token: `font.${font}` },
        weight: nearestWeight(o.weight ?? 700, this.theme.fonts[font]),
        size: { v: Math.round(o.size) },
        align: o.centre ? "center" : "left",
        fill: { v: token(o.ink ?? "text") },
      },
      // The origin of text is its first baseline.
      this.motion(cue, [at[0], at[1] + o.size * 0.8], [1, 1]),
    );
  }

  art(cue: Cue, art: Art, b: Box): void {
    const asset = artAsset(art, this.ids);
    this.ops.push({ type: "asset.add", params: { asset } });
    this.add(
      "vector",
      cue,
      { assetId: asset.id },
      this.motion(cue, [b.x + b.w / 2, b.y + b.h / 2], [b.w / art.width, b.h / art.height]),
    );
  }

  private pictureId(key: PictureKey): string {
    const known = this.pictures.get(key);
    if (known) return known;
    const asset = pictureAsset(key, this.ids);
    this.ops.push({ type: "asset.add", params: { asset } });
    this.pictures.set(key, asset.id);
    return asset.id;
  }

  /** A square cut from a photograph, for a layer that moves with another one. */
  print(
    cue: Cue,
    key: PictureKey,
    side: number,
    transform: Partial<LayerTransform>,
    more: Parameters<Reel["add"]>[4],
  ): void {
    const { width, height } = PICTURES[key];
    const k = side / Math.min(width, height);
    this.add(
      "image",
      cue,
      { assetId: this.pictureId(key) },
      { scale: { v: [k, k] }, ...transform },
      more,
    );
  }

  /** A photograph that fills its box and moves a little inside it. */
  picture(cue: Cue, key: PictureKey, b: Box, o: PictureOptions = {}): void {
    const { width, height } = PICTURES[key];
    const asset = this.pictureId(key);
    const start = this.frame(cue.in);
    const end = this.frame(cue.out ?? this.comp.duration);
    const cover = Math.max(b.w / width, b.h / height);
    const [z0, z1] = o.zoom ?? [1, 1.1];
    const [fx, fy] = o.focus ?? [0.5, 0.5];
    // Never so far to one side that the edge of the picture shows.
    const place = (zoom: number): { at: Vec2; scale: Vec2 } => {
      const k = cover * zoom;
      const slack: Vec2 = [(width * k - b.w) / 2, (height * k - b.h) / 2];
      const shift = (focus: number, side: number, room: number) =>
        Math.max(-room, Math.min(room, (0.5 - focus) * side * k));
      return {
        at: [
          b.x + b.w / 2 + shift(fx, width, slack[0]),
          b.y + b.h / 2 + shift(fy, height, slack[1]),
        ],
        scale: [k, k],
      };
    };
    const from = place(z0);
    const to = place(z1);
    const whole = b.x <= 0 && b.y <= 0 && b.x + b.w >= this.W && b.y + b.h >= this.H;
    // The frame arrives; the picture behind it only moves on.
    const frame = this.motion({ move: "cut", ...cue }, [b.x + b.w / 2, b.y + b.h / 2], [1, 1]);
    const wipe = cue.move === "wipe";
    const matte =
      whole && !wipe
        ? undefined
        : this.add(
            "shape",
            { ...cue, name: `${cue.name}, frame` },
            { size: { v: [b.w, b.h] }, fill: { v: "#ffffff" } },
            wipe
              ? this.motion(cue, [b.x, b.y + b.h / 2], [1, 1], [-b.w / 2, 0])
              : { ...frame, opacity: { v: 1 } },
          );
    this.add(
      "image",
      cue,
      { assetId: asset },
      {
        position: steady(start, from.at, end, to.at),
        scale: steady(start, from.scale, end, to.scale),
        ...(frame.opacity && { opacity: frame.opacity }),
      },
      matte ? { matte: { layerId: matte, mode: "alpha" } } : {},
    );
  }

  /** A line whose letters, words or lines arrive one after another within `over` seconds. */
  letters(
    cue: Cue,
    text: string,
    at: Vec2,
    o: {
      size: number;
      ink?: Ink;
      weight?: number;
      centre?: boolean;
      right?: boolean;
      font?: "display" | "body";
      unit?: "letter" | "word" | "line";
      over?: number;
      tracking?: number;
      leading?: number;
      /** Where a letter comes from, in shares of its size. */
      from?: Vec2;
      scale?: number;
      rotate?: number;
      width?: number;
      /** Letter by letter at an even pace, as if somebody typed. */
      typed?: boolean;
    },
  ): void {
    const font = o.font ?? "display";
    const start = this.frame(cue.in);
    const done = this.frame(Math.min(start + (o.over ?? 0.8), cue.out ?? this.comp.duration));
    const [dx, dy] = o.from ?? [0, 0.6];
    this.add(
      "text",
      cue,
      {
        text,
        font: { token: `font.${font}` },
        weight: nearestWeight(o.weight ?? 700, this.theme.fonts[font]),
        size: { v: Math.round(o.size) },
        align: o.centre ? "center" : o.right ? "right" : "left",
        fill: { v: token(o.ink ?? "text") },
        tracking: { v: o.tracking ?? -0.02 },
        leading: { v: o.leading ?? 1.05 },
        ...(o.width && { width: Math.round(o.width) }),
        animators: [
          createTextAnimator(
            {
              name: "Arrive",
              position: { v: [dx * o.size, dy * o.size] },
              opacity: { v: 0 },
              ...(o.scale !== undefined && { scale: { v: [o.scale, o.scale] as Vec2 } }),
              ...(o.rotate !== undefined && { rotation: { v: o.rotate } }),
              selector: {
                unit: o.unit ?? "letter",
                shape: o.typed ? "square" : "ramp-up",
                offset: o.typed
                  ? steady(start, 0, done, 1)
                  : {
                      v: 1,
                      keys: [
                        { t: start, v: -1, out: [0.3, 0.4] },
                        { t: done, v: 1, in: [0.4, 1] },
                      ],
                    },
              },
            },
            this.ids,
          ),
        ],
      },
      this.motion({ ...cue, move: "cut" }, [at[0], at[1] + o.size * 0.8], [1, 1]),
    );
  }

  /** A line that draws itself between `in` and `in + over`. */
  stroke(
    cue: Cue,
    path: BezierPath,
    o: { ink: Ink; width: number; over?: number; fill?: Ink; from?: number },
    transform: Partial<LayerTransform> = {},
  ): string {
    const start = this.frame(cue.in);
    const end = this.frame(Math.min(start + (o.over ?? 1), cue.out ?? this.comp.duration));
    return this.add(
      "shape",
      cue,
      {
        shape: "path",
        path: { v: path },
        fill: o.fill ? { v: token(o.fill) } : null,
        stroke: { v: token(o.ink) },
        strokeWidth: { v: o.width },
        strokeCap: "round",
        strokeJoin: "round",
        trim: {
          start: { v: 0 },
          end: {
            v: 1,
            keys: [
              { t: start, v: o.from ?? 0, out: [0.4, 0] },
              { t: end, v: 1, in: [0.3, 1] },
            ],
          },
          offset: { v: 0 },
        },
      },
      { position: { v: [0, 0] }, ...transform },
    );
  }

  /** Shows a 3D scene over the whole picture. */
  stage(made: Stage, name: string): void {
    const { layer, ops } = made.layer(this.comp, name);
    this.ops.push(...ops);
    this.layers.push(layer);
  }

  /** Largest size at which every line fits, from the widths of the real font. */
  most(lines: readonly string[], width: number, ideal: number, weight = 700, ls = -0.02): number {
    const { family } = this.theme.fonts.display;
    return Math.min(
      ideal,
      ...lines.map((l) => width / Math.max(0.01, lineWidth(l, family, weight, ls))),
    );
  }

  /** Largest size at which the line fits. */
  fit(text: string, width: number, ideal: number, em = 0.6): number {
    return Math.min(ideal, width / (text.length * em));
  }

  /** What was made so far, to go into a film that exists. */
  made(): { ops: Operation[]; layers: Layer[] } {
    return { ops: this.ops, layers: this.layers };
  }

  document(): RuneDocument {
    const composition: Composition = {
      ...this.comp,
      layers: Object.fromEntries(this.layers.map((l) => [l.id, l])),
      layerOrder: this.layers.map((l) => l.id),
    };
    return filmDocument(this.theme, this.settings, [
      ...this.ops,
      { type: "composition.add", params: { composition } },
    ]);
  }
}

/** A project with one empty artboard of the size of the film, for its poster, and the film. */
export function filmDocument(
  theme: Theme,
  settings: FilmSettings,
  ops: readonly Operation[],
): RuneDocument {
  const { ids = createId, width, height } = settings;
  const base = createDocument({
    name: settings.name,
    kind: "graphic",
    ids,
    dna: buildDNA(theme),
    ...(settings.now !== undefined && { now: settings.now }),
  });
  const page = base.pages[base.pageOrder[0] as string];
  if (!page) throw new Error("A project needs a page");
  const result = commit(
    base,
    [
      {
        type: "page.update",
        params: { pageId: page.id, name: "Poster", artboard: { width, height } },
      },
      {
        type: "node.insert",
        params: {
          parentId: page.rootId,
          node: {
            type: "section",
            name: "Artboard",
            style: {
              base: {
                position: "relative",
                width,
                height,
                overflow: "hidden",
                backgroundColor: token("bg"),
              },
            },
          },
        },
      },
      ...ops,
    ],
    { actor: "user", ids },
  );
  if (!result.ok) throw new Error(`Film failed: ${result.error.code} ${result.error.message}`);
  return result.doc;
}
