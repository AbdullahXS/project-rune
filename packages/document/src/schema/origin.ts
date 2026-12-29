import { z } from "zod";
import { IsoDateTimeSchema } from "./primitives.ts";

/** Where something in a project came from, and what may be done with it. */

const DaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const WebAddressSchema = z
  .string()
  .max(2048)
  .regex(/^https:\/\/[^\s<>"']+$/);

/** A stored file that shows a licence was given: a receipt, a letter, a picture of a page. */
export const PROOF_MIMES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
] as const;
export const ProofSchema = z.strictObject({
  name: z.string().min(1).max(200),
  key: z.string().regex(/^[a-zA-Z0-9/_.-]{1,256}$/),
  mime: z.enum(PROOF_MIMES),
  bytes: z
    .number()
    .int()
    .min(1)
    .max(50 * 1024 * 1024),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type Proof = z.infer<typeof ProofSchema>;

export const AssetCreditSchema = z.strictObject({
  author: z.string().max(200).optional(),
  sourceUrl: WebAddressSchema.optional(),
  license: z.string().max(200).optional(),
  /** The last day the licence allows its use, as YYYY-MM-DD, when it has an end. */
  until: DaySchema.optional(),
  /** The day the file was downloaded, as YYYY-MM-DD. */
  retrieved: DaySchema.optional(),
  /** What was agreed, in one's own words. */
  note: z.string().max(2000).optional(),
  proof: ProofSchema.optional(),
});
export type AssetCredit = z.infer<typeof AssetCreditSchema>;

/** The entry of a library that this is a copy of. A newer one is offered, never taken by itself. */
export const LibraryOriginSchema = z.strictObject({
  /** Which library: `mine`, `pack:<id>`, or an organisation's id. */
  library: z.string().min(1).max(120),
  id: z.string().min(1).max(200),
  /** The state that was copied, as the library names it. */
  version: z.string().min(1).max(120).optional(),
});
export type LibraryOrigin = z.infer<typeof LibraryOriginSchema>;

export const TagSchema = z.string().min(1).max(40);
export const MAX_TAGS = 50;

/** Optional parts of every asset, spread into the schema of each kind. */
export const assetRecordShape = {
  tags: z.array(TagSchema).min(1).max(MAX_TAGS).optional(),
  addedAt: IsoDateTimeSchema.optional(),
  from: LibraryOriginSchema.optional(),
  credit: AssetCreditSchema.optional(),
};
