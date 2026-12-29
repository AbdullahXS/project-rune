/** Small builders for test documents, in the shape the document package validates. */
import type { Composition, Layer, RuneDocument } from "@rune/document";

/**
 * What the page complained about. Reading pixels back makes a driver without a graphics chip say
 * that this takes time (its category carries a GL_ name of its own); that is no fault.
 */
export const faults = (messages: string[], kind: RegExp) =>
  messages.filter((m) => kind.test(m) && !/GL Driver Message \(OpenGL, Performance/.test(m));

export const v = <T>(value: T) => ({ v: value });
export const keys = <T>(...list: [number, T][]) => ({
  v: list[0]?.[1] as T,
  keys: list.map(([t, value]) => ({ t, v: value })),
});

let count = 0;
const id = (prefix: string) => `${prefix}_${String(++count).padStart(8, "0")}`;

export type Extra = Record<string, unknown> & {
  position?: [number, number] | object;
  scale?: [number, number];
  rotation?: number | object;
  opacity?: number;
};

export function layer(type: Layer["type"], props: object, extra: Extra = {}): Layer {
  const { position = [0, 0], scale = [1, 1], rotation = 0, opacity = 1, ...rest } = extra;
  return {
    id: id("l"),
    name: type,
    type,
    start: 0,
    end: 10,
    blend: "normal",
    masks: [],
    effects: [],
    transform: {
      anchor: v([0, 0]),
      position: Array.isArray(position) ? v(position) : position,
      scale: v(scale),
      rotation: typeof rotation === "number" ? v(rotation) : rotation,
      opacity: v(opacity),
    },
    props,
    ...rest,
  } as unknown as Layer;
}

export function shape(
  size: [number, number],
  fill: string | null,
  extra: Extra = {},
  props: object = {},
): Layer {
  return layer(
    "shape",
    {
      shape: "rect",
      size: v(size),
      radius: v(0),
      points: v(5),
      inner: v(0.5),
      fill: fill === null ? null : v(fill),
      stroke: null,
      strokeWidth: v(0),
      ...props,
    },
    extra,
  );
}

export function text(content: string, size: number, extra: Extra = {}, props: object = {}): Layer {
  return layer(
    "text",
    {
      text: content,
      font: { token: "font.sans" },
      weight: 700,
      size: v(size),
      tracking: v(0),
      leading: v(1.15),
      align: "center",
      fill: v("#ffffff"),
      stroke: null,
      strokeWidth: v(0),
      ...props,
    },
    extra,
  );
}

export const effect = (type: string, params: Record<string, unknown> = {}) => ({
  id: id("e"),
  type,
  params: Object.fromEntries(
    Object.entries(params).map(([k, value]) => [
      k,
      typeof value === "string" && !value.startsWith("#") ? value : v(value),
    ]),
  ),
});

export const mask = (points: [number, number][], extra: Record<string, unknown> = {}) => {
  const { feather = 0, expansion = 0, opacity = 1, ...rest } = extra;
  return {
    id: id("m"),
    mode: "add",
    path: v({ closed: true, points: points.map((p) => ({ p })) }),
    feather: v(feather),
    expansion: v(expansion),
    opacity: v(opacity),
    ...rest,
  };
};

export const box = (x: number, y: number, w: number, h: number): [number, number][] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

export function composition(
  layers: Layer[],
  extra: Partial<Composition> & { id?: string } = {},
): Composition {
  return {
    id: "k_main0000",
    name: "Main",
    width: 320,
    height: 200,
    fps: 30,
    duration: 2,
    background: "#000000",
    motionBlur: { enabled: false, shutter: 180, samples: 64 },
    layers: Object.fromEntries(layers.map((l) => [l.id, l])),
    layerOrder: layers.map((l) => l.id),
    ...extra,
  };
}

/** The colour look that the harness page knows as `a_look0000`. */
export const LOOK = {
  id: "a_look0000",
  kind: "look",
  name: "Swirl",
  origin: "upload",
  storage: { key: "l", sha256: "look", bytes: 1, mime: "application/x-cube" },
};

export function document(...comps: Composition[]): RuneDocument {
  return {
    dna: {
      color: { accent: { value: "#7c5cff" } },
      font: {
        sans: { family: "Segoe UI", source: "system", weights: [400, 700], fallback: "sans-serif" },
        serif: { family: "Georgia", source: "system", weights: [400], fallback: "serif" },
        gone: { family: "Gone Grotesk", source: "google", weights: [400], fallback: "serif" },
      },
    },
    assets: {
      a_photo000: {
        id: "a_photo000",
        kind: "image",
        name: "Photo",
        origin: "upload",
        storage: { key: "p", mime: "image/png", bytes: 1, width: 400, height: 300, sha256: "0" },
      },
      a_missing0: {
        id: "a_missing0",
        kind: "image",
        name: "Lost picture",
        origin: "upload",
        storage: { key: "q", mime: "image/png", bytes: 1, width: 10, height: 10, sha256: "1" },
      },
      a_draw0000: {
        id: "a_draw0000",
        kind: "vector",
        name: "Mark",
        origin: "drawn",
        viewBox: [0, 0, 100, 100],
        rootIds: ["v_ring0000"],
        nodes: {
          v_ring0000: {
            id: "v_ring0000",
            type: "ellipse",
            cx: 50,
            cy: 50,
            rx: 40,
            ry: 40,
            fill: "none",
            stroke: { token: "color.accent" },
            strokeWidth: 12,
          },
        },
      },
    },
    compositions: Object.fromEntries(comps.map((c) => [c.id, c])),
  } as unknown as RuneDocument;
}

export const animator = (set: Record<string, unknown>, selector: Record<string, unknown> = {}) => ({
  id: id("x"),
  name: "Animator",
  ...set,
  selector: {
    unit: "letter",
    start: v(0),
    end: v(1),
    offset: v(0),
    amount: v(1),
    shape: "square",
    ...selector,
  },
});

export const curve = (
  closed: boolean,
  ...points: { p: [number, number]; i?: [number, number]; o?: [number, number] }[]
) => v({ closed, points });
