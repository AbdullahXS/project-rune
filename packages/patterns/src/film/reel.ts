/** Builds a composition from cues: what appears, where, when and how it arrives. */
import {
  type Composition,
  commit,
  createComposition,
  createDocument,
  createId,
  createLayer,
  type IdFactory,
  type Layer,
  type LayerProps,
  type LayerTransform,
  type Operation,
  type RuneDocument,
  type Vec2,
} from "@rune/document";
import { type Art, artAsset, type Ink } from "../art.ts";
import { token } from "../scene.ts";
import { buildDNA, nearestWeight, type Theme } from "../theme.ts";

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

  add<T extends "shape" | "text" | "vector" | "null">(
    type: T,
    cue: Cue,
    props: Partial<LayerProps<T>>,
    transform: Partial<LayerTransform>,
  ): void {
    this.layers.push(
      createLayer(this.comp, type, {
        ids: this.ids,
        name: cue.name,
        start: this.frame(cue.in),
        end: this.frame(cue.out ?? this.comp.duration),
        props,
        transform,
      } as never) as unknown as Layer,
    );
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

  /** Largest size at which the line fits. */
  fit(text: string, width: number, ideal: number, em = 0.6): number {
    return Math.min(ideal, width / (text.length * em));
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
