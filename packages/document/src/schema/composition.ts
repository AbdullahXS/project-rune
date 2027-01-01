import { z } from "zod";
import {
  animated,
  ColorAnim,
  NumberAnim,
  PathAnim,
  PositionAnim,
  TimeSchema,
  Vec2Anim,
} from "./animation.ts";
import { CaptionsPropsSchema } from "./captions.ts";
import { EffectSchema } from "./effects.ts";
import { AssetIdSchema, ColorValueSchema, GradientSchema, tokenRef } from "./primitives.ts";
import { SceneLayerPropsSchema } from "./scene.ts";
import { FluidPropsSchema, ParticlesPropsSchema } from "./simulation.ts";
import { SoundFxSchema } from "./sound.ts";
import { StabiliseSchema } from "./stabilise.ts";
import { TransitionInSchema, TransitionOutSchema } from "./transition.ts";
import { TextAnimatorSchema } from "./type-animation.ts";

/** Compositions: animated layers on a timeline, drawn by the GPU compositor (ADR-0020). */

export const CompositionIdSchema = z.string().regex(/^k_[A-Za-z0-9]{6,32}$/);
export const LayerIdSchema = z.string().regex(/^l_[A-Za-z0-9]{6,32}$/);
export const MaskIdSchema = z.string().regex(/^m_[A-Za-z0-9]{6,32}$/);

export const LAYER_BLEND_MODES = [
  "normal",
  "darken",
  "multiply",
  "color-burn",
  "linear-burn",
  "lighten",
  "screen",
  "color-dodge",
  "add",
  "overlay",
  "soft-light",
  "hard-light",
  "vivid-light",
  "linear-light",
  "pin-light",
  "hard-mix",
  "difference",
  "exclusion",
  "subtract",
  "divide",
  "hue",
  "saturation",
  "color",
  "luminosity",
] as const;
export type LayerBlendMode = (typeof LAYER_BLEND_MODES)[number];

export const LayerTransformSchema = z.strictObject({
  /** The point of the layer that sits at `position`; rotation and scale turn around it. */
  anchor: Vec2Anim,
  position: PositionAnim,
  /** 1 is the original size; negative mirrors. */
  scale: Vec2Anim,
  /** Degrees, clockwise. Not wrapped, so 720 is two turns. */
  rotation: NumberAnim,
  opacity: animated(z.number().min(0).max(1)),
});
export type LayerTransform = z.infer<typeof LayerTransformSchema>;

export const MaskSchema = z.strictObject({
  id: MaskIdSchema,
  name: z.string().max(120).optional(),
  mode: z.enum(["add", "subtract", "intersect", "none"]),
  inverted: z.boolean().optional(),
  /** In layer pixels. */
  path: PathAnim,
  feather: animated(z.number().min(0).max(2000)),
  expansion: animated(z.number().min(-2000).max(2000)),
  opacity: animated(z.number().min(0).max(1)),
});
export type Mask = z.infer<typeof MaskSchema>;

export const MATTE_MODES = ["alpha", "alpha-inverted", "luma", "luma-inverted"] as const;

const positive = animated(z.number().min(0).max(100000));
/** `null` paints nothing. A gradient wins over the colour. */
const paint = {
  fill: ColorAnim.nullable(),
  fillGradient: GradientSchema.optional(),
  stroke: ColorAnim.nullable(),
  strokeWidth: positive,
  strokeCap: z.enum(["butt", "round", "square"]).optional(),
  strokeJoin: z.enum(["miter", "round", "bevel"]).optional(),
};
const fraction = animated(z.number().min(0).max(1));

/**
 * The values are seconds of the source; the times of the keys are times of the composition, like
 * those of every other property. When set it takes the place of `offset` and `speed`: a slope of 1
 * is normal speed, a level stretch stands still and a falling one runs backwards.
 */
const sourceTime = animated(z.number().min(0).max(360000)).optional();

const playback = {
  /** Time inside the file when the layer starts. */
  offset: z.number().min(0).max(360000),
  /** Pitch follows the speed, as on tape, unless `keepPitch` is set. */
  speed: z.number().min(0.01).max(100),
  time: sourceTime,
  /** Voices and music keep their pitch at another speed. */
  keepPitch: z.boolean().optional(),
  /** 1 is the volume of the file. */
  volume: animated(z.number().min(0).max(8)),
  /** Where it is heard: -1 left, 1 right. Left out: as it was recorded. */
  pan: animated(z.number().min(-1).max(1)).optional(),
  muted: z.boolean().optional(),
  /** Seconds, inside the layer's own start and end. */
  fadeIn: z.number().min(0).max(3600),
  fadeOut: z.number().min(0).max(3600),
  sound: SoundFxSchema.optional(),
};

export const LAYER_PROPS_SCHEMAS = {
  /** Drawn around its own centre: 0,0 is the middle of the shape. */
  shape: z.strictObject({
    shape: z.enum(["rect", "ellipse", "polygon", "star", "path"]),
    size: Vec2Anim,
    /** Corner radius of a rectangle, polygon or star. */
    radius: positive,
    /** Corners of a polygon, points of a star. */
    points: animated(z.number().min(3).max(200)),
    /** Inner radius of a star as a fraction of the outer one. */
    inner: fraction,
    /** Only for `shape: "path"`. */
    path: PathAnim.optional(),
    ...paint,
    /** The drawn part of the outline, 0–1, for lines that draw themselves. Offset is in turns. */
    trim: z
      .strictObject({
        start: fraction,
        end: fraction,
        offset: animated(z.number().min(-1000).max(1000)),
      })
      .optional(),
    /** Dashes along the outline, in layer pixels. */
    dash: z
      .strictObject({
        length: positive,
        gap: positive,
        offset: animated(z.number().min(-1e6).max(1e6)),
      })
      .optional(),
    /** Bends the outline like something alive. `evolution` moves it on. */
    wiggle: z
      .strictObject({
        size: positive,
        /** Bends along the whole outline. */
        detail: animated(z.number().min(1).max(200)),
        evolution: animated(z.number().min(-1000).max(1000)),
        seed: z.number().int().min(0).max(100000),
      })
      .optional(),
    /** Copies of the shape. Each step adds to the one before, around the shape's own 0,0. */
    repeat: z
      .strictObject({
        copies: animated(z.number().min(0).max(500)),
        /** Moves the whole row by this many steps. */
        offset: animated(z.number().min(-1000).max(1000)),
        position: Vec2Anim,
        scale: Vec2Anim,
        rotation: NumberAnim,
        /** Opacity of the last copy; those between fade towards it. */
        fade: fraction,
      })
      .optional(),
  }),
  /** 0,0 is the start of the first baseline; with `width`, the box starts there. */
  text: z.strictObject({
    text: z.string().max(10000),
    font: tokenRef("font"),
    weight: z.number().int().min(100).max(900),
    italic: z.boolean().optional(),
    size: animated(z.number().min(1).max(5000)),
    /** Extra space between letters, in em. */
    tracking: animated(z.number().min(-1).max(20)),
    /** Line height as a multiple of the size. */
    leading: animated(z.number().min(0.1).max(10)),
    align: z.enum(["left", "center", "right"]),
    /** Wraps lines at this width. Left out: only at line breaks. */
    width: z.number().min(1).max(100000).optional(),
    ...paint,
    /** Move letters, words or lines one after another. Several add up. */
    animators: z.array(TextAnimatorSchema).max(32).optional(),
    /** The baseline follows this path, in layer pixels; the first line only runs along it. */
    path: PathAnim.optional(),
    /** Where the text starts on the path, as a fraction of its length. */
    pathOffset: animated(z.number().min(-10).max(10)).optional(),
  }),
  /** Raster picture at its own pixel size; 0,0 is the centre. */
  image: z.strictObject({ assetId: AssetIdSchema }),
  /** Vector drawing at its view box size; 0,0 is the centre. */
  vector: z.strictObject({ assetId: AssetIdSchema }),
  /** Footage at its own pixel size; 0,0 is the centre. */
  video: z.strictObject({
    assetId: AssetIdSchema,
    ...playback,
    loop: z.boolean().optional(),
    stabilise: StabiliseSchema.optional(),
    /** The camera of a multicam shoot this clip is: its source, or a cut taken from it. */
    angle: z.number().int().min(1).max(16).optional(),
  }),
  /** Sound only. Its transform, masks and effects do nothing. */
  audio: z.strictObject({ assetId: AssetIdSchema, ...playback, loop: z.boolean().optional() }),
  /** Another composition, with its own time. 0,0 is the centre. */
  comp: z.strictObject({
    compId: CompositionIdSchema,
    /** Time inside the nested composition when this layer starts. */
    offset: TimeSchema,
    speed: z.number().min(0.01).max(100),
    /** As for footage. */
    time: animated(TimeSchema).optional(),
  }),
  /** A 3D scene seen by a camera. 0,0 is the centre. */
  scene: SceneLayerPropsSchema,
  /** Snow, sparks, dust, drops. 0,0 is the centre; particles may leave the frame. */
  particles: ParticlesPropsSchema,
  /** Smoke, fire and ink. 0,0 is the centre. */
  fluid: FluidPropsSchema,
  /** Subtitles, all on one layer with their own times. */
  captions: CaptionsPropsSchema,
  /** Effects on everything below. */
  adjustment: z.strictObject({}),
  /** Draws nothing; other layers follow it. */
  null: z.strictObject({}),
} as const;
export type LayerType = keyof typeof LAYER_PROPS_SCHEMAS;
export const LAYER_TYPES = Object.keys(LAYER_PROPS_SCHEMAS) as LayerType[];
export type LayerProps<T extends LayerType> = z.infer<(typeof LAYER_PROPS_SCHEMAS)[T]>;

const base = {
  id: LayerIdSchema,
  name: z.string().min(1).max(120),
  /** Visible from `start` up to, not including, `end`. */
  start: TimeSchema,
  end: TimeSchema,
  hidden: z.boolean().optional(),
  solo: z.boolean().optional(),
  locked: z.boolean().optional(),
  /** Follows this layer's position, scale and rotation (not its opacity). */
  parentId: LayerIdSchema.optional(),
  blend: z.enum(LAYER_BLEND_MODES),
  /** Shown only where another layer is. That layer is then not drawn by itself. */
  matte: z.strictObject({ layerId: LayerIdSchema, mode: z.enum(MATTE_MODES) }).optional(),
  motionBlur: z.boolean().optional(),
  /** How the layer comes and goes. Between two layers the later one carries it. */
  transitionIn: TransitionInSchema.optional(),
  transitionOut: TransitionOutSchema.optional(),
  transform: LayerTransformSchema,
  masks: z.array(MaskSchema).max(64),
  /** Applied from first to last. */
  effects: z.array(EffectSchema).max(64),
};
const layerOf = <T extends LayerType>(type: T) =>
  z.strictObject({ ...base, type: z.literal(type), props: LAYER_PROPS_SCHEMAS[type] });

export const LayerSchema = z.discriminatedUnion("type", [
  layerOf("shape"),
  layerOf("text"),
  layerOf("image"),
  layerOf("vector"),
  layerOf("video"),
  layerOf("audio"),
  layerOf("comp"),
  layerOf("scene"),
  layerOf("particles"),
  layerOf("fluid"),
  layerOf("captions"),
  layerOf("adjustment"),
  layerOf("null"),
]);
export type Layer = z.infer<typeof LayerSchema>;
export type LayerOf<T extends LayerType> = Extract<Layer, { type: T }>;

export const MotionBlurSchema = z.strictObject({
  enabled: z.boolean(),
  /** How long the shutter is open, in degrees of one frame: 180 is half a frame. */
  shutter: z.number().min(1).max(720),
  /** Most samples per frame in an export; the renderer takes fewer for small movements. */
  samples: z.number().int().min(2).max(256),
});

export const CompositionSettingsShape = {
  name: z.string().min(1).max(120),
  width: z.number().int().min(16).max(16384),
  height: z.number().int().min(16).max(16384),
  fps: z.number().min(1).max(240),
  /** Seconds. */
  duration: z.number().min(0.01).max(36000),
  background: ColorValueSchema,
  motionBlur: MotionBlurSchema,
} as const;

export const CompositionSchema = z.strictObject({
  id: CompositionIdSchema,
  ...CompositionSettingsShape,
  layers: z.record(LayerIdSchema, LayerSchema),
  /** Bottom to top. */
  layerOrder: z.array(LayerIdSchema).max(5000),
});
export type Composition = z.infer<typeof CompositionSchema>;
