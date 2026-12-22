import { z } from "zod";
import { AssetSchema } from "./assets.ts";
import { VisualDNASchema } from "./dna.ts";
import { NodeSchema } from "./nodes.ts";
import {
  AssetIdSchema,
  DocIdSchema,
  IsoDateTimeSchema,
  NodeIdSchema,
  PageIdSchema,
} from "./primitives.ts";

export const CURRENT_SCHEMA_VERSION = 1 as const;

export const SeoSchema = z.strictObject({
  title: z.string().max(120).optional(),
  description: z.string().max(320).optional(),
  ogImage: AssetIdSchema.optional(),
});

/** `""` is the home page. Otherwise lowercase kebab-case. */
export const SlugSchema = z.string().regex(/^(?:|[a-z0-9]+(?:-[a-z0-9]+)*)$/);

export const PageSchema = z.strictObject({
  id: PageIdSchema,
  name: z.string().min(1).max(120),
  slug: SlugSchema,
  rootId: NodeIdSchema,
  seo: SeoSchema.optional(),
});
export type Page = z.infer<typeof PageSchema>;

export const DocumentMetaSchema = z.strictObject({
  name: z.string().min(1).max(200),
  kind: z.enum(["website", "ui", "graphic"]),
  lang: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  seo: SeoSchema.optional(),
});

export const DocumentSettingsSchema = z.strictObject({
  /** Max-width breakpoints (desktop-first). Integrity check requires tablet > mobile. */
  breakpoints: z.strictObject({
    tablet: z.number().int().min(600).max(1600),
    mobile: z.number().int().min(320).max(900),
  }),
});

export const DocumentSchema = z.strictObject({
  format: z.literal("rune"),
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  id: DocIdSchema,
  meta: DocumentMetaSchema,
  settings: DocumentSettingsSchema,
  dna: VisualDNASchema,
  pages: z.record(PageIdSchema, PageSchema),
  pageOrder: z.array(PageIdSchema).min(1).max(200),
  nodes: z.record(NodeIdSchema, NodeSchema),
  assets: z.record(AssetIdSchema, AssetSchema),
});

export type RuneDocument = z.infer<typeof DocumentSchema>;
