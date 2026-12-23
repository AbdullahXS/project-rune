import type { EffectType, Keyframe, TextAnimator } from "@rune/document";
import type { EasingName } from "@rune/motion";

/**
 * A preset is data. It produces ordinary animators, keys, effects and shape operators through
 * operations, so everything it does stays editable and nothing is baked.
 */

export const PRESET_KINDS = [
  "text-in",
  "text-out",
  "layer-in",
  "layer-out",
  "loop",
  "look",
  "shape",
] as const;
export type PresetKind = (typeof PRESET_KINDS)[number];

export const KIND_LABELS: Record<PresetKind, string> = {
  "text-in": "Text in",
  "text-out": "Text out",
  "layer-in": "Layer in",
  "layer-out": "Layer out",
  loop: "Loop",
  look: "Look",
  shape: "Shape",
};

export type Ease = EasingName | "hold";
/** A moment of a preset: share of its duration, value, and how it leaves for the next one. */
export type Step<V> = readonly [u: number, value: V, ease?: Ease];

export type TransformTrack =
  /** Added to the layer's own position. */
  | { on: "position"; unit: "px" | "box"; keys: Step<readonly [number, number]>[] }
  /** Times the layer's own scale. */
  | { on: "scale"; keys: Step<number | readonly [number, number]>[] }
  /** Degrees added to the layer's own rotation. */
  | { on: "rotation"; keys: Step<number>[] }
  /** Times the layer's own opacity. */
  | { on: "opacity"; keys: Step<number>[] };

export interface AnimatorRecipe {
  unit: "letter" | "word" | "line";
  /**
   * reveal: units follow one another · trail: a bell just behind a reveal, for overshoot ·
   * settle: all units together · sweep: a wave that keeps crossing · wiggle: each by itself.
   */
  motion: "reveal" | "trail" | "settle" | "sweep" | "wiggle";
  /** How many units are under way at once. */
  overlap?: number;
  /** Last unit first. */
  backward?: boolean;
  shuffle?: boolean;
  /** Units switch at once, without in-between. */
  hard?: boolean;
  /** Fast first and settling late (or the reverse when leaving): the change is split in two. */
  soft?: boolean;
  ease?: Ease;
  speed?: number;
  /** In em. */
  position?: readonly [number, number];
  scale?: readonly [number, number];
  rotation?: number;
  opacity?: number;
  /** In em. */
  blur?: number;
  /** In em. */
  tracking?: number;
  fill?: string;
}

export type ParamRecipe = number | string | readonly [number, number] | { keys: Step<number>[] };
export interface EffectRecipe {
  type: EffectType;
  /** Distances are written for a frame 1080 px on its short side. */
  params?: Record<string, ParamRecipe>;
}

/** Numbers of a shape operator. `box` values are shares of the layer's own width and height. */
export type ShapeValue =
  | number
  | { box: readonly [number, number] }
  | { short: number }
  | readonly [number, number]
  | { px: number }
  /** `own`: shares of what the layer has · `px`: pixels of a 1080 frame · `turn`: adds up. */
  | { keys: Step<number>[]; own?: boolean; px?: boolean; turn?: boolean };

export interface ShapeRecipe {
  trim?: { start?: ShapeValue; end?: ShapeValue; offset?: ShapeValue };
  dash?: { length: ShapeValue; gap: ShapeValue; offset?: ShapeValue };
  wiggle?: { size: ShapeValue; detail: ShapeValue; evolution?: ShapeValue };
  repeat?: {
    copies: ShapeValue;
    offset?: ShapeValue;
    position?: ShapeValue;
    scale?: ShapeValue;
    rotation?: ShapeValue;
    fade?: ShapeValue;
  };
  /** Give the shape an outline when it has none. */
  stroke?: boolean;
  /** `in`: the fill arrives once the outline has · `none`: an outline only. */
  fill?: "in" | "none";
}

export interface Recipe {
  id: string;
  name: string;
  kind: PresetKind;
  /** Seconds of the motion, or of one cycle of a loop. */
  duration: number;
  /** Seconds a letter takes; fewer letters make the whole shorter than `duration`. */
  each?: number;
  /** When a shape preset happens: once from the playhead (default), or again and again. */
  cycle?: boolean;
  /** Only for this kind of layer. */
  needs?: "text" | "shape";
  tracks?: TransformTrack[];
  animators?: AnimatorRecipe[];
  effects?: EffectRecipe[];
  shape?: ShapeRecipe;
}

/** A preset made concrete for one layer: real times, real pixels, transform values as changes. */
export interface Plan {
  tracks: {
    on: "position" | "scale" | "rotation" | "opacity";
    keys: Keyframe<number | [number, number]>[];
  }[];
  animators: TextAnimator[];
  effects: Record<string, unknown>[];
  /** Shape operators by `props` name, written whole. */
  shape: Record<string, unknown>;
  outline: boolean;
}
