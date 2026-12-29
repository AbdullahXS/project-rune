import { z } from "zod";
import { assetRecordShape } from "./origin.ts";
import { AssetIdSchema } from "./primitives.ts";

/** A colour look: a .cube file, kept as it came so that it can be saved again for other programs. */
export const LOOK_MIME = "application/x-cube";
export const MAX_LOOK_BYTES = 16 * 1024 * 1024;

export const LookAssetSchema = z.strictObject({
  id: AssetIdSchema,
  kind: z.literal("look"),
  name: z.string().min(1).max(120),
  storage: z.strictObject({
    key: z.string().regex(/^[a-zA-Z0-9/_.-]{1,256}$/),
    mime: z.literal(LOOK_MIME),
    bytes: z.number().int().min(1).max(MAX_LOOK_BYTES),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  origin: z.enum(["upload", "generated", "library"]),
  ...assetRecordShape,
});
export type LookAsset = z.infer<typeof LookAssetSchema>;
