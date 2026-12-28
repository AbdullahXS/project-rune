/** The packs that exist, in a list that comes with Rune. Its hashes decide what is installed. */
import { z } from "zod";
import {
  HashSchema,
  PACK_KINDS,
  PACK_LICENCES,
  PACK_LIMITS,
  PackIdSchema,
  type PackLicence,
  PackVersionSchema,
} from "./manifest.ts";

/** The only place packs come from. The Windows app holds the same address (packs.rs). */
export const PACK_RELEASES = "https://github.com/AbdullahXS/project-rune/releases/download/";

const CatalogueEntrySchema = z.strictObject({
  id: PackIdSchema,
  version: PackVersionSchema,
  name: z.string().min(1).max(60),
  url: z
    .string()
    .max(300)
    .refine(
      (url) =>
        url.startsWith(PACK_RELEASES) &&
        /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(url.slice(PACK_RELEASES.length)),
    ),
  bytes: z.number().int().min(1).max(PACK_LIMITS.archive),
  sha256: HashSchema,
  /** Only true once the archive can be downloaded. Until then nobody is told of the pack. */
  published: z.boolean(),
  contents: z.partialRecord(z.enum(PACK_KINDS), z.number().int().min(1)),
  licences: z.array(z.enum(Object.keys(PACK_LICENCES) as [PackLicence, ...PackLicence[]])).min(1),
  sources: z.array(z.string().min(1).max(80)).min(1).max(20),
  /** A few items to judge by; their pictures come with Rune, in public/packs. */
  examples: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(120),
        picture: z
          .string()
          .regex(/^[a-z0-9-]+\/\d\.(webp|jpg|png|svg)$/)
          .optional(),
      }),
    )
    .max(8),
});
export type CatalogueEntry = z.infer<typeof CatalogueEntrySchema>;

export const CatalogueSchema = z.strictObject({ packs: z.array(CatalogueEntrySchema).max(100) });

export async function loadCatalogue(): Promise<CatalogueEntry[]> {
  const answer = await fetch("/packs/list.json");
  if (!answer.ok) throw new Error(`The list of packs is missing (${answer.status})`);
  return CatalogueSchema.parse(await answer.json()).packs.filter((pack) => pack.published);
}
