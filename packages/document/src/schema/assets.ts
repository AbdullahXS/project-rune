import { z } from "zod";
import { ChartSchema } from "./chart.ts";
import { DraftingSchema } from "./drafting.ts";
import {
  BlendSchema,
  BrushSchema,
  PathDataSchema,
  StrokeProfileSchema,
  VectorPaintSchema,
} from "./line.ts";
import { type LookAsset, LookAssetSchema } from "./look.ts";
import { MESH_MIME, meshAssetShape } from "./mesh.ts";
import { assetRecordShape } from "./origin.ts";
import {
  AssetIdSchema,
  GradientSchema,
  HexColorSchema,
  SpotNameSchema,
  VectorNodeIdSchema,
} from "./primitives.ts";
import { RawSourceSchema } from "./raw.ts";
import { CameraPathIdSchema, CameraPathSchema } from "./stabilise.ts";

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

/** How a generator made an asset, so that it can be opened and changed again. */
export const RecipeSchema = z.strictObject({
  generator: z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),
  version: z.number().int().min(1).max(1000),
  seed: z.number().int().min(0).max(0xffffffff),
  settings: z.record(
    z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,31}$/),
    z.union([z.number(), z.boolean(), z.string().max(200)]),
  ),
  /** Hex colours or `color.<key>` tokens, in the order the generator takes them. */
  colors: z
    .array(z.string().regex(/^(#[0-9a-fA-F]{6}|color\.[a-zA-Z][a-zA-Z0-9_-]{0,47})$/))
    .min(1)
    .max(8),
});
export type Recipe = z.infer<typeof RecipeSchema>;

const Signed = z.number().min(-100).max(100);
const Share = z.number().min(0).max(100);
/** Corrections computed on the pixels. All are neutral at 0 or when absent. */
export const PictureAdjustSchema = z.strictObject({
  exposure: Signed.optional(),
  highlights: Signed.optional(),
  shadows: Signed.optional(),
  vibrance: Signed.optional(),
  temperature: Signed.optional(),
  tint: Signed.optional(),
  sharpness: Share.optional(),
  grain: Share.optional(),
  vignette: Signed.optional(),
  /** Dark and light end of a two-colour picture, and how strongly it replaces the original. */
  duotone: z
    .strictObject({ dark: HexColorSchema, light: HexColorSchema, amount: Share })
    .optional(),
  /** One colour made transparent. `edges` keeps areas that do not touch the border. */
  cutout: z
    .strictObject({
      color: HexColorSchema,
      tolerance: Share,
      soft: Share,
      edges: z.boolean().optional(),
    })
    .optional(),
  /** A picture as large as this one or smaller, in greys: white stays, black goes. */
  mask: z.strictObject({ asset: AssetIdSchema }).optional(),
});
export type PictureAdjust = z.infer<typeof PictureAdjustSchema>;

/** The layers behind a picture, in a file of their own (`@rune/raster`), and the picture before them. */
export const PictureLayersSchema = z.strictObject({
  key: StorageRefSchema.shape.key,
  mime: z.literal("application/vnd.rune.layers"),
  bytes: z
    .number()
    .int()
    .min(1)
    .max(1024 * 1024 * 1024),
  sha256: StorageRefSchema.shape.sha256,
  /** The file as it was before it was edited; parts of it are used by the layers. */
  original: StorageRefSchema,
});
const Cell = z.number().int().min(0).max(32768);
/** Where the frames of a sprite sheet lie on its picture. */
export const SpriteSheetSchema = z.strictObject({
  frames: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(120),
        /** Milliseconds. */
        duration: z.number().int().min(1).max(60000),
        /** As the frame stands, also when it lies turned on the sheet. */
        rect: z.strictObject({ x: Cell, y: Cell, w: Cell.min(1), h: Cell.min(1) }),
        turned: z.boolean(),
        /** Place of the kept part in the whole frame. */
        inside: z.strictObject({ x: Cell, y: Cell }),
        size: z.strictObject({ w: Cell.min(1), h: Cell.min(1) }),
      }),
    )
    .min(1)
    .max(2048),
  animations: z
    .array(z.strictObject({ name: z.string().min(1).max(120), from: Cell, to: Cell }))
    .max(500),
});
export type SpriteSheet = z.infer<typeof SpriteSheetSchema>;

export const ImageAssetSchema = z.strictObject({
  id: AssetIdSchema,
  kind: z.literal("image"),
  name: NameSchema,
  storage: StorageRefSchema,
  /** The stored file holds Display P3 colours. Absent: sRGB, unless it was developed from RAW. */
  wide: z.literal(true).optional(),
  /** How this picture was made from another one, so that it can be adjusted again. */
  edit: z.strictObject({ source: AssetIdSchema, adjust: PictureAdjustSchema }).optional(),
  /** Edited with layers: `storage` is what they add up to. */
  layers: PictureLayersSchema.optional(),
  /** Developed from a camera's RAW file. */
  raw: RawSourceSchema.optional(),
  origin: z.enum(["upload", "generated", "library"]),
  ...assetRecordShape,
  recipe: RecipeSchema.optional(),
  sheet: SpriteSheetSchema.optional(),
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
  ...assetRecordShape,
  /**
   * Advance widths of the printable ASCII characters in thousandths of the size, kept so that a
   * device without the file can order substitutes by the lines they would move.
   */
  widths: z.array(z.number().int().min(0).max(8000)).length(95).optional(),
});

/** Files that play. They can be far larger than pictures, so they are read in pieces. */
const mediaShape = {
  key: StorageRefSchema.shape.key,
  bytes: z
    .number()
    .int()
    .min(1)
    .max(64 * 1024 ** 3),
  /** Seconds. */
  duration: z.number().min(0.001).max(360000),
  sha256: StorageRefSchema.shape.sha256,
};
export const VIDEO_MIMES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
] as const;
export const AUDIO_MIMES = [
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/wav",
  "audio/ogg",
  "audio/flac",
  "audio/webm",
] as const;

export const VideoAssetSchema = z.strictObject({
  id: AssetIdSchema,
  kind: z.literal("video"),
  name: NameSchema,
  storage: z.strictObject({
    ...mediaShape,
    mime: z.enum(VIDEO_MIMES),
    /** As shown: after the rotation stored in the file. */
    width: z.number().int().min(1).max(20000),
    height: z.number().int().min(1).max(20000),
    /** Average; footage may have a variable rate. */
    fps: z.number().min(0.01).max(1000),
    hasAudio: z.boolean(),
  }),
  origin: z.enum(["upload", "generated", "library"]),
  ...assetRecordShape,
  /** How its camera moved, for each stretch that was measured. Clips name the one they go by. */
  cameraPaths: z.record(CameraPathIdSchema, CameraPathSchema).optional(),
});

export const AudioAssetSchema = z.strictObject({
  id: AssetIdSchema,
  kind: z.literal("audio"),
  name: NameSchema,
  storage: z.strictObject({ ...mediaShape, mime: z.enum(AUDIO_MIMES) }),
  origin: z.enum(["upload", "generated", "library"]),
  ...assetRecordShape,
});

const fileShape = {
  key: StorageRefSchema.shape.key,
  bytes: z
    .number()
    .int()
    .min(1)
    .max(500 * 1024 * 1024),
  sha256: StorageRefSchema.shape.sha256,
};

/** 3D model, read only by Rune's own importer. */
export const ModelAssetSchema = z.strictObject({
  id: AssetIdSchema,
  kind: z.literal("model"),
  name: NameSchema,
  storage: z.strictObject({ ...fileShape, mime: z.literal("model/gltf-binary") }),
  /** Read once at import, for the parts list and for warnings. */
  stats: z.strictObject({
    triangles: z.number().int().min(0),
    parts: z.array(z.string().min(1).max(200)).max(2000),
    size: z.tuple([z.number().min(0), z.number().min(0), z.number().min(0)]),
  }),
  origin: z.enum(["upload", "generated", "library"]),
  ...assetRecordShape,
});
export type ModelAsset = z.infer<typeof ModelAssetSchema>;

/** An editable mesh: its points and faces are in the file (see schema/mesh.ts). */
export const MeshAssetSchema = z.strictObject({
  ...meshAssetShape,
  storage: z.strictObject({ ...fileShape, mime: z.literal(MESH_MIME) }),
  ...assetRecordShape,
});
export type MeshAsset = z.infer<typeof MeshAssetSchema>;

/** Picture of light from all directions, for lighting and reflections. */
export const EnvironmentAssetSchema = z.strictObject({
  id: AssetIdSchema,
  kind: z.literal("environment"),
  name: NameSchema,
  storage: z.strictObject({ ...fileShape, mime: z.enum(["image/vnd.radiance", "image/x-exr"]) }),
  origin: z.enum(["upload", "generated", "library"]),
  ...assetRecordShape,
});
export type EnvironmentAsset = z.infer<typeof EnvironmentAssetSchema>;

// ── vector ────────────────────────────────────────────────────────────────────
export const LINE_ENDS = [
  "none",
  "arrow",
  "triangle",
  "circle",
  "square",
  "diamond",
  "bar",
] as const;
export type LineEnd = (typeof LINE_ENDS)[number];

const vectorBase = {
  id: VectorNodeIdSchema,
  name: z.string().max(120).optional(),
  hidden: z.boolean().optional(),
  fill: VectorPaintSchema.optional(),
  /** Wins over `fill`, which stays as the solid fallback. */
  fillGradient: GradientSchema.optional(),
  stroke: VectorPaintSchema.optional(),
  strokeWidth: z.number().min(0).max(1000).optional(),
  strokeLinecap: z.enum(["butt", "round", "square"]).optional(),
  strokeLinejoin: z.enum(["miter", "round", "bevel"]).optional(),
  fillRule: z.enum(["nonzero", "evenodd"]).optional(),
  opacity: z.number().min(0).max(1).optional(),
  /** Name of the ink this is printed with by itself, such as CutContour. Applies to a whole group. */
  spot: SpotNameSchema.optional(),
  /** Dash and gap lengths along the outline, in artwork units. */
  strokeDash: z.array(z.number().min(0).max(1000)).min(1).max(6).optional(),
  /** Marks at the two ends of an open outline. */
  strokeStart: z.enum(LINE_ENDS).optional(),
  strokeEnd: z.enum(LINE_ENDS).optional(),
  /** Size of those marks, in outline widths. */
  strokeEndSize: z.number().min(1).max(20).optional(),
  /** Width at the two ends as a share of the full width in the middle. */
  strokeTaper: z
    .strictObject({ start: z.number().min(0).max(1), end: z.number().min(0).max(1) })
    .optional(),
  /** Wins over `strokeTaper`. */
  strokeProfile: StrokeProfileSchema.optional(),
  /** Draws the line with a pen or a motif instead of an even stroke. */
  brush: BrushSchema.optional(),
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

const liveBox = { x: num, y: num, width: pos, height: pos };
const Ratio = z.number().min(0).max(1);
const Turn = z.number().min(-360).max(360);
/** The numbers a path was drawn from. `d` always holds the finished outline. */
export const LiveShapeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...liveBox,
    kind: z.literal("rect"),
    /** Clockwise from the top left. */
    corners: z.tuple([pos, pos, pos, pos]),
    corner: z.enum(["round", "cut", "scoop"]).optional(),
  }),
  z.strictObject({
    ...liveBox,
    kind: z.literal("ellipse"),
    /** Degrees clockwise from the top. */
    start: Turn,
    sweep: Turn,
    inner: Ratio,
  }),
  z.strictObject({
    ...liveBox,
    kind: z.literal("polygon"),
    sides: z.number().int().min(3).max(64),
    round: Ratio,
  }),
  z.strictObject({
    ...liveBox,
    kind: z.literal("star"),
    points: z.number().int().min(3).max(64),
    /** How far the inner corners are pulled in. */
    depth: Ratio,
    round: Ratio,
  }),
  z.strictObject({
    ...liveBox,
    kind: z.literal("arrow"),
    head: Ratio,
    thickness: Ratio,
    double: z.boolean().optional(),
  }),
  z.strictObject({
    ...liveBox,
    kind: z.literal("bubble"),
    radius: pos,
    side: z.enum(["top", "right", "bottom", "left"]),
    at: Ratio,
    tail: Ratio,
    spread: Ratio,
  }),
]);
export type LiveShape = z.infer<typeof LiveShapeSchema>;

/** Copies of a group's contents. The first copy is the contents themselves. */
export const RepeatSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("radial"),
    count: z.number().int().min(2).max(64),
    radius: num,
    /** Degrees the copies are spread over. */
    sweep: Turn,
    turn: z.boolean(),
    /** Change from the first to the last copy. */
    scale: z.number().min(0.05).max(4).optional(),
    fade: Ratio.optional(),
  }),
  z.strictObject({
    kind: z.literal("grid"),
    columns: z.number().int().min(1).max(24),
    rows: z.number().int().min(1).max(24),
    gapX: num,
    gapY: num,
    /** Every second row moved by this share of a step. */
    shift: Ratio.optional(),
    /** Degrees added from the first to the last copy. */
    rotate: Turn.optional(),
    scale: z.number().min(0.05).max(4).optional(),
    fade: Ratio.optional(),
  }),
]);
export type Repeat = z.infer<typeof RepeatSchema>;

export const VectorNodeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...vectorBase,
    type: z.literal("group"),
    children: z.array(VectorNodeIdSchema).max(5000),
    repeat: RepeatSchema.optional(),
    /** The children drawn as one outline. They stay in the group, so they can still be moved. */
    combine: z
      .strictObject({
        kind: z.enum(["union", "subtract", "intersect", "exclude"]),
        d: PathDataSchema,
      })
      .optional(),
    blend: BlendSchema.optional(),
  }),
  z.strictObject({
    ...vectorBase,
    type: z.literal("path"),
    d: PathDataSchema,
    live: LiveShapeSchema.optional(),
  }),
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
  ...assetRecordShape,
  recipe: RecipeSchema.optional(),
  /** A technical drawing: the exact geometry that `nodes` shows at its drawing scale. */
  drafting: DraftingSchema.optional(),
  chart: ChartSchema.optional(),
});

export const AssetSchema = z.discriminatedUnion("kind", [
  ImageAssetSchema,
  VectorAssetSchema,
  FontAssetSchema,
  VideoAssetSchema,
  AudioAssetSchema,
  ModelAssetSchema,
  MeshAssetSchema,
  EnvironmentAssetSchema,
  LookAssetSchema,
]);
export type Asset = z.infer<typeof AssetSchema>;
export type ImageAsset = z.infer<typeof ImageAssetSchema>;
export type FontAsset = z.infer<typeof FontAssetSchema>;
export type VectorAsset = z.infer<typeof VectorAssetSchema>;
export type VideoAsset = z.infer<typeof VideoAssetSchema>;
export type AudioAsset = z.infer<typeof AudioAssetSchema>;
export type MediaAsset =
  VideoAsset | AudioAsset | ModelAsset | MeshAsset | EnvironmentAsset | LookAsset;

/**
 * Footage, sound, 3D models, pictures of light and colour looks: used by compositions only, never by pages, and
 * often too large to hold whole.
 */
export const isMediaAsset = (asset: Asset | undefined): asset is MediaAsset =>
  asset?.kind === "video" ||
  asset?.kind === "audio" ||
  asset?.kind === "model" ||
  asset?.kind === "mesh" ||
  asset?.kind === "environment" ||
  asset?.kind === "look";

export interface AssetFile {
  sha256: string;
  mime: string;
  bytes: number;
  /**
   * Too large to hold whole, or not needed to show the asset, so read and sent in pieces: footage,
   * sound, picture layers, RAW, the proof of a licence. The project is complete without it.
   */
  large: boolean;
}

/** Every stored file an asset needs. What it shows comes first, the proof of its licence last. */
export function assetFiles(asset: Asset): AssetFile[] {
  const { proof } = asset.credit ?? {};
  const files = shownFiles(asset);
  if (!proof) return files;
  return [...files, { sha256: proof.sha256, mime: proof.mime, bytes: proof.bytes, large: true }];
}

function shownFiles(asset: Asset): AssetFile[] {
  if (asset.kind === "vector") return [];
  const { sha256, mime, bytes } = asset.storage;
  const own = { sha256, mime, bytes, large: isMediaAsset(asset) };
  if (asset.kind !== "image") return [own];
  const { raw } = asset;
  const files = raw
    ? [own, { sha256: raw.sha256, mime: raw.mime, bytes: raw.bytes, large: true }]
    : [own];
  if (!asset.layers) return files;
  const { original, ...layers } = asset.layers;
  return [
    ...files,
    { sha256: layers.sha256, mime: layers.mime, bytes: layers.bytes, large: true },
    { sha256: original.sha256, mime: original.mime, bytes: original.bytes, large: false },
  ];
}
