import { z } from "zod";
import {
  AssetIdSchema,
  ColorValueSchema,
  GradientSchema,
  VectorNodeIdSchema,
} from "./primitives.ts";

const NameSchema = z.string().min(1).max(120);

export const StorageRefSchema = z.strictObject({
  key: z.string().regex(/^[a-zA-Z0-9/_.-]{1,256}$/),
  mime: z.enum(["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif"]),
  bytes: z
    .number()
    .int()
    .min(1)
    .max(50 * 1024 * 1024),
  width: z.number().int().min(1).max(20000),
  height: z.number().int().min(1).max(20000),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export const AssetCreditSchema = z.strictObject({
  author: z.string().max(200).optional(),
  sourceUrl: z
    .string()
    .max(2048)
    .regex(/^https:\/\/[^\s<>"']+$/)
    .optional(),
  license: z.string().max(200).optional(),
});

export const ImageAssetSchema = z.strictObject({
  id: AssetIdSchema,
  kind: z.literal("image"),
  name: NameSchema,
  storage: StorageRefSchema,
  origin: z.enum(["upload", "generated", "library"]),
  credit: AssetCreditSchema.optional(),
});

/** Uploaded brand font, referenced by a `font` token with `source: "asset"`. */
export const FontAssetSchema = z.strictObject({
  id: AssetIdSchema,
  kind: z.literal("font"),
  name: NameSchema,
  storage: z.strictObject({
    key: StorageRefSchema.shape.key,
    mime: z.enum(["font/woff2", "font/woff", "font/ttf", "font/otf"]),
    bytes: StorageRefSchema.shape.bytes,
    sha256: StorageRefSchema.shape.sha256,
  }),
  credit: AssetCreditSchema.optional(),
});

// ── vector ────────────────────────────────────────────────────────────────────
const Paint = z.union([ColorValueSchema, z.literal("none")]);

const vectorBase = {
  id: VectorNodeIdSchema,
  name: z.string().max(120).optional(),
  hidden: z.boolean().optional(),
  fill: Paint.optional(),
  /** Wins over `fill`, which stays as the solid fallback. */
  fillGradient: GradientSchema.optional(),
  stroke: Paint.optional(),
  strokeWidth: z.number().min(0).max(1000).optional(),
  strokeLinecap: z.enum(["butt", "round", "square"]).optional(),
  strokeLinejoin: z.enum(["miter", "round", "bevel"]).optional(),
  fillRule: z.enum(["nonzero", "evenodd"]).optional(),
  opacity: z.number().min(0).max(1).optional(),
  transform: z
    .strictObject({
      x: z.number(),
      y: z.number(),
      rotate: z.number().min(-360).max(360),
      scaleX: z.number().min(-100).max(100),
      scaleY: z.number().min(-100).max(100),
    })
    .optional(),
};
const num = z.number().min(-1e6).max(1e6);
const pos = z.number().min(0).max(1e6);

/** Path data restricted to SVG path command characters and numbers. */
export const PathDataSchema = z.string().regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]{1,200000}$/);

export const VectorNodeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...vectorBase,
    type: z.literal("group"),
    children: z.array(VectorNodeIdSchema).max(5000),
  }),
  z.strictObject({ ...vectorBase, type: z.literal("path"), d: PathDataSchema }),
  z.strictObject({
    ...vectorBase,
    type: z.literal("rect"),
    x: num,
    y: num,
    width: pos,
    height: pos,
    rx: pos.optional(),
  }),
  z.strictObject({ ...vectorBase, type: z.literal("ellipse"), cx: num, cy: num, rx: pos, ry: pos }),
  z.strictObject({ ...vectorBase, type: z.literal("line"), x1: num, y1: num, x2: num, y2: num }),
]);
export type VectorNode = z.infer<typeof VectorNodeSchema>;

export const VectorAssetSchema = z.strictObject({
  id: AssetIdSchema,
  kind: z.literal("vector"),
  name: NameSchema,
  viewBox: z.tuple([num, num, pos, pos]),
  nodes: z.record(VectorNodeIdSchema, VectorNodeSchema),
  rootIds: z.array(VectorNodeIdSchema).max(5000),
  origin: z.enum(["drawn", "generated", "imported"]),
  credit: AssetCreditSchema.optional(),
});

export const AssetSchema = z.discriminatedUnion("kind", [
  ImageAssetSchema,
  VectorAssetSchema,
  FontAssetSchema,
]);
export type Asset = z.infer<typeof AssetSchema>;
export type ImageAsset = z.infer<typeof ImageAssetSchema>;
export type FontAsset = z.infer<typeof FontAssetSchema>;
export type VectorAsset = z.infer<typeof VectorAssetSchema>;
