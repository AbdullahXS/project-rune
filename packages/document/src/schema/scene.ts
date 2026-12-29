import { z } from "zod";
import { animated, ColorAnim, keyed, keyShape, NumberAnim, TimeSchema } from "./animation.ts";
import { ModifiersSchema } from "./mesh.ts";
import { AssetIdSchema, ColorValueSchema, tokenRef } from "./primitives.ts";
import { TextAnimatorIdSchema, TextSelectorSchema } from "./type-animation.ts";

/**
 * 3D scenes, shown by layers of a composition (ADR-0020, stage 3).
 *
 * Space: right-handed, y up, z towards the viewer, 0,0,0 in the middle of the scene. One unit is
 * one composition pixel for a plane at z = 0 seen by the default camera, so a logo keeps its size
 * when it becomes 3D. (Layers in a composition stay y down; only the scene is y up.)
 * Rotation: degrees, applied x, then y, then z, not wrapped, so 720 is two turns.
 * For lens blur one unit is one millimetre.
 */
export const SceneIdSchema = z.string().regex(/^s_[A-Za-z0-9]{6,32}$/);
export const ObjectIdSchema = z.string().regex(/^o_[A-Za-z0-9]{6,32}$/);
export const MaterialIdSchema = z.string().regex(/^r_[A-Za-z0-9]{6,32}$/);
const CompositionIdSchema = z.string().regex(/^k_[A-Za-z0-9]{6,32}$/);

const coordinate = z.number().min(-1e6).max(1e6);
export const Vec3Schema = z.tuple([coordinate, coordinate, coordinate]);
export type Vec3 = z.infer<typeof Vec3Schema>;
export const Vec3Anim = animated(Vec3Schema);
/** Position keys may bend the path between them, for camera moves without corners. */
export const Position3Anim = keyed(Vec3Schema, {
  ...keyShape,
  v: Vec3Schema,
  pathOut: Vec3Schema.optional(),
  pathIn: Vec3Schema.optional(),
});
const unit = animated(z.number().min(0).max(1));
const length = animated(z.number().min(0).max(1e5));
const name = z.string().min(1).max(120);

// ── materials ───────────────────────────────────────────────────────────────
/** A picture, footage, or a live composition: a label that is itself a design. */
export const TextureSchema = z.strictObject({
  source: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("asset"), assetId: AssetIdSchema }),
    z.strictObject({ kind: z.literal("comp"), compId: CompositionIdSchema, offset: TimeSchema }),
  ]),
  /** How many times it repeats across the surface. */
  repeat: z.tuple([z.number().min(0.001).max(1000), z.number().min(0.001).max(1000)]).optional(),
  offset: z.tuple([z.number().min(-1000).max(1000), z.number().min(-1000).max(1000)]).optional(),
  rotation: z.number().min(-360).max(360).optional(),
});

export const MaterialSchema = z.strictObject({
  id: MaterialIdSchema,
  name,
  /** May be a colour token: a brand change reaches the 3D logo without anyone opening it. */
  color: ColorAnim,
  metalness: unit,
  roughness: unit,
  clearcoat: unit.optional(),
  clearcoatRoughness: unit.optional(),
  /** 1 is clear glass. `ior` and `thickness` matter only above 0. */
  transmission: unit.optional(),
  ior: z.number().min(1).max(2.5).optional(),
  thickness: length.optional(),
  emissive: z
    .strictObject({ color: ColorAnim, intensity: animated(z.number().min(0).max(1000)) })
    .optional(),
  opacity: unit.optional(),
  maps: z
    .strictObject({
      color: TextureSchema.optional(),
      normal: TextureSchema.optional(),
      roughness: TextureSchema.optional(),
      metalness: TextureSchema.optional(),
      emissive: TextureSchema.optional(),
      opacity: TextureSchema.optional(),
    })
    .optional(),
});
export type Material = z.infer<typeof MaterialSchema>;

// ── objects ─────────────────────────────────────────────────────────────────
const extrude = {
  depth: length,
  bevel: z
    .strictObject({
      size: length,
      profile: z.enum(["round", "chamfer"]),
      segments: z.number().int().min(1).max(32),
    })
    .optional(),
};
/** Only `front` is needed; the others fall back to it. */
const faces = z.strictObject({
  front: MaterialIdSchema,
  side: MaterialIdSchema.optional(),
  bevel: MaterialIdSchema.optional(),
});

/** Copies without copied data. Everything is worked out from the settings, so it stays editable. */
export const CopiesSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("grid"),
    count: z.tuple([
      z.number().int().min(1).max(200),
      z.number().int().min(1).max(200),
      z.number().int().min(1).max(200),
    ]),
    gap: Vec3Anim,
  }),
  z.strictObject({
    kind: z.literal("ring"),
    count: z.number().int().min(1).max(5000),
    radius: length,
    /** Turn each copy to face outwards. */
    face: z.boolean().optional(),
  }),
  z.strictObject({
    kind: z.literal("scatter"),
    count: z.number().int().min(1).max(5000),
    box: Vec3Anim,
    /** Same seed, same places: preview and export agree. */
    seed: z.number().int().min(0).max(0xffffffff),
    turn: z.number().min(0).max(360).optional(),
    scale: z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]).optional(),
  }),
]);

/** Letters, words or lines moving one after another, in space. Selection works as in 2D text. */
export const SceneTextAnimatorSchema = z.strictObject({
  id: TextAnimatorIdSchema,
  name,
  off: z.boolean().optional(),
  selector: TextSelectorSchema,
  position: Vec3Anim.optional(),
  /** Each unit turns around its own middle. */
  rotation: Vec3Anim.optional(),
  scale: Vec3Anim.optional(),
  opacity: unit.optional(),
});
export type SceneTextAnimator = z.infer<typeof SceneTextAnimatorSchema>;

/** How a body behaves when falling is worked out. The result is keyframes, not something live. */
export const PhysicsSchema = z.strictObject({
  kind: z.enum(["falls", "stands"]),
  /** Against a body of the same size. */
  weight: z.number().min(0.01).max(100).optional(),
  bounce: z.number().min(0).max(1).optional(),
  friction: z.number().min(0).max(2).optional(),
});
export type Physics = z.infer<typeof PhysicsSchema>;

const objectBase = {
  id: ObjectIdSchema,
  name,
  parentId: ObjectIdSchema.optional(),
  hidden: z.boolean().optional(),
  locked: z.boolean().optional(),
  position: Position3Anim,
  rotation: Vec3Anim,
  scale: Vec3Anim,
};
const solid = {
  ...objectBase,
  copies: CopiesSchema.optional(),
  castShadow: z.boolean().optional(),
  receiveShadow: z.boolean().optional(),
  /** Worked out in this order each time; what the object is made of stays editable. */
  modifiers: ModifiersSchema.optional(),
  physics: PhysicsSchema.optional(),
};

export const SceneObjectSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...objectBase, type: z.literal("group"), copies: CopiesSchema.optional() }),
  /**
   * Stays text: words, font and spacing are edited like any other text and never become a mesh.
   * x = 0 is the edge the lines are aligned to; y = 0 is halfway between the top of the first line's
   * capitals and the last baseline. The middle of the depth is at z = 0.
   */
  z.strictObject({
    ...solid,
    type: z.literal("text"),
    text: z.string().max(2000),
    font: tokenRef("font"),
    weight: z.number().int().min(100).max(900),
    italic: z.boolean().optional(),
    size: animated(z.number().min(1).max(5000)),
    tracking: animated(z.number().min(-1).max(20)),
    leading: animated(z.number().min(0.1).max(10)),
    align: z.enum(["left", "center", "right"]),
    animators: z.array(SceneTextAnimatorSchema).max(32).optional(),
    ...extrude,
    materials: faces,
  }),
  /** Stays linked to the drawing: change the logo asset and the 3D logo follows. */
  z.strictObject({
    ...solid,
    type: z.literal("vector"),
    assetId: AssetIdSchema,
    /** `drawing`: each part keeps its own colour on the front; `materials.front` gives the finish. */
    frontColor: z.enum(["drawing", "material"]),
    ...extrude,
    materials: faces,
  }),
  z.strictObject({
    ...solid,
    type: z.literal("shape"),
    shape: z.enum(["box", "sphere", "cylinder", "cone", "torus", "capsule"]),
    size: Vec3Anim,
    /** Rounded edges of a box or cylinder. */
    radius: length.optional(),
    material: MaterialIdSchema,
  }),
  z.strictObject({
    ...solid,
    type: z.literal("plane"),
    size: animated(z.tuple([z.number().min(0).max(1e5), z.number().min(0).max(1e5)])),
    material: MaterialIdSchema,
    bothSides: z.boolean().optional(),
  }),
  /**
   * Imported file, its middle at 0. Its own materials are used unless a part is named here; a part
   * is everything with the same material in the file.
   */
  z.strictObject({
    ...solid,
    type: z.literal("model"),
    assetId: AssetIdSchema,
    /** Longest side in scene units, so files made in metres arrive at a usable size. */
    fit: z.number().min(0.001).max(1e5),
    parts: z.record(z.string().min(1).max(200), MaterialIdSchema).optional(),
  }),
  /** Points and faces edited by hand. Each face names one of the materials by its place here. */
  z.strictObject({
    ...solid,
    type: z.literal("mesh"),
    assetId: AssetIdSchema,
    materials: z.array(MaterialIdSchema).min(1).max(64),
    /** Smooth faces that meet at more degrees than this keep an edge. */
    edgeAngle: z.number().min(0).max(180).optional(),
  }),
  z.strictObject({
    ...objectBase,
    type: z.literal("light"),
    light: z.enum(["sun", "point", "spot", "area"]),
    color: ColorAnim,
    intensity: animated(z.number().min(0).max(10000)),
    /** Area lights only: width and height. */
    size: animated(z.tuple([z.number().min(0).max(1e5), z.number().min(0).max(1e5)])).optional(),
    /** Spot lights only: full angle in degrees, and how soft its edge is. */
    angle: animated(z.number().min(1).max(179)).optional(),
    softness: unit.optional(),
    castShadow: z.boolean().optional(),
  }),
  z.strictObject({
    ...objectBase,
    type: z.literal("camera"),
    /** Full-frame millimetres, the number photographers know. 36 mm is the sensor width. */
    lens: animated(z.number().min(8).max(800)),
    /** Looks at this object; `rotation` then only rolls the camera. */
    targetId: ObjectIdSchema.optional(),
    blur: z
      .strictObject({
        fStop: animated(z.number().min(0.5).max(64)),
        focus: z.discriminatedUnion("kind", [
          z.strictObject({ kind: z.literal("object"), objectId: ObjectIdSchema }),
          z.strictObject({ kind: z.literal("distance"), distance: length }),
        ]),
      })
      .optional(),
  }),
]);
export type SceneObject = z.infer<typeof SceneObjectSchema>;
export type SceneObjectType = SceneObject["type"];
export type SceneObjectOf<T extends SceneObjectType> = Extract<SceneObject, { type: T }>;

// ── scene ───────────────────────────────────────────────────────────────────
export const EnvironmentSchema = z.strictObject({
  /** Built-in light set-ups are made in code (softboxes), so no picture has to be licensed. */
  source: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("studio"),
      preset: z.enum(["soft", "contrast", "rim", "daylight"]),
    }),
    z.strictObject({ kind: z.literal("asset"), assetId: AssetIdSchema }),
    z.strictObject({ kind: z.literal("none") }),
  ]),
  intensity: animated(z.number().min(0).max(100)),
  rotation: NumberAnim,
});

export const SceneSettingsShape = {
  name,
  environment: EnvironmentSchema,
  /** Haze in the air. Lights show their beams in it, with the shadows things cast through it. */
  haze: z
    .strictObject({
      color: ColorAnim,
      /** Share of light lost over 1000 units. */
      density: unit,
      /** How strongly lights show in it. */
      beams: animated(z.number().min(0).max(10)),
      /** Beams are brighter towards the light: 0 is even. */
      forward: z.number().min(-0.95).max(0.95).optional(),
      /** Lies on this height and thins out over `depth` units above it; left out: everywhere. */
      layer: z.strictObject({ y: NumberAnim, depth: length }).optional(),
    })
    .optional(),
  /** `null` is see-through: the layers below show. */
  background: ColorValueSchema.nullable(),
  /** A floor that shows only shadow and reflection. */
  ground: z
    .strictObject({ y: NumberAnim, shadow: unit, softness: unit, reflection: unit })
    .optional(),
} as const;

export const SceneSchema = z.strictObject({
  id: SceneIdSchema,
  ...SceneSettingsShape,
  objects: z.record(ObjectIdSchema, SceneObjectSchema),
  objectOrder: z.array(ObjectIdSchema).max(5000),
  materials: z.record(MaterialIdSchema, MaterialSchema),
});
export type Scene = z.infer<typeof SceneSchema>;

/**
 * Props of the new layer type `scene`. The scene is stored once in `document.scenes` and shown by
 * any number of layers. A wide and a tall advert use the same scene with different cameras.
 */
export const SceneLayerPropsSchema = z.strictObject({
  sceneId: SceneIdSchema,
  cameraId: ObjectIdSchema.optional(),
  /** The view in composition pixels. */
  width: z.number().int().min(16).max(16384),
  height: z.number().int().min(16).max(16384),
  offset: TimeSchema,
  speed: z.number().min(0.01).max(100),
  /** The second of the scene that is shown, in place of `offset` and `speed`, as for footage. */
  time: animated(TimeSchema).optional(),
});
