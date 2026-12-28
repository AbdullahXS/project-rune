import { z } from "zod";
import { animated } from "./animation.ts";
import { AssetIdSchema } from "./primitives.ts";

/**
 * Editable meshes and what is worked out on top of them.
 *
 * The points and faces of a mesh are not in the document. They are a file beside it, found by its
 * SHA-256, like a photograph: a scan of a million faces would make every save, every undo step and
 * every sync carry megabytes of text. The document holds the reference and a few numbers. Each
 * edit writes a new file and points to it, so undo only has to point back.
 */
export const MESH_MIME = "application/x-rune-mesh";

export const meshAssetShape = {
  id: AssetIdSchema,
  kind: z.literal("mesh"),
  name: z.string().min(1).max(120),
  /** For the panel, and to know what a mesh costs before it is opened. */
  stats: z.strictObject({
    points: z.number().int().min(0),
    faces: z.number().int().min(0),
  }),
  origin: z.enum(["drawn", "upload", "generated", "library"]),
};

export const ModifierIdSchema = z.string().regex(/^m_[A-Za-z0-9]{6,32}$/);
const ObjectRef = z.string().regex(/^o_[A-Za-z0-9]{6,32}$/);
const axis = z.enum(["x", "y", "z"]);
const share = z.number().min(0).max(1);
const length = animated(z.number().min(0).max(1e5));
const angle = animated(z.number().min(-36000).max(36000));
const coordinate = z.number().min(-1e6).max(1e6);
const vector = animated(z.tuple([coordinate, coordinate, coordinate]));

const base = {
  id: ModifierIdSchema,
  /** Left out of the result, kept in the list. */
  off: z.boolean().optional(),
};

/** Steps worked out in order each time the object is drawn. What is below them stays as it was. */
export const ModifierSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.literal("mirror"),
    axis,
    /** Where the mirror stands on its axis. */
    at: animated(coordinate),
    /** Takes away what is already on the far side. */
    cut: z.boolean(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("array"),
    count: z.number().int().min(1).max(1000),
    /** From each copy to the next. */
    offset: vector,
    turn: vector,
    /** Copies that touch become one body. */
    join: z.boolean(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("subdivide"),
    levels: z.number().int().min(1).max(6),
    smooth: z.boolean(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("bevel"),
    width: length,
    segments: z.number().int().min(1).max(32),
    /** 0.5 is round, 0.25 flat, less is hollow. */
    profile: share,
    /** Only edges where the surface turns by more degrees than this. */
    angle: z.number().min(0).max(180),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("boolean"),
    how: z.enum(["union", "subtract", "intersect"]),
    /** The other body, where it stands. Usually hidden itself. */
    objectId: ObjectRef.optional(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("thickness"),
    amount: length,
    /** -1 inwards, 1 outwards. */
    side: z.number().min(-1).max(1),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("smooth"),
    strength: share,
    repeat: z.number().int().min(0).max(100),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("bend"),
    axis,
    angle,
    /** Turns the side it bends to around the axis, in degrees. */
    direction: angle,
    /** The part that is bent, as shares of the length; the rest stays straight. */
    from: animated(share),
    to: animated(share),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("twist"),
    axis,
    angle,
    from: animated(share),
    to: animated(share),
  }),
]);
export type Modifier = z.infer<typeof ModifierSchema>;
export type ModifierKind = Modifier["kind"];
export type ModifierOf<K extends ModifierKind> = Extract<Modifier, { kind: K }>;
export const ModifiersSchema = z.array(ModifierSchema).max(32);
