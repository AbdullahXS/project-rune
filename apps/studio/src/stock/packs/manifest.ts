/** What a content pack says about itself. It is read from a downloaded file, so nothing is taken on trust. */
import { z } from "zod";

export const PACK_KINDS = [
  "picture",
  "illustration",
  "texture",
  "sound",
  "model",
  "light",
  "font",
] as const;
export type PackKind = (typeof PACK_KINDS)[number];

/** Nothing else may be in a pack: these ask nothing of the work that uses an item. */
export const PACK_LICENCES = {
  "CC0-1.0": "CC0 1.0",
  "Public domain": "Public domain",
  "OFL-1.1": "SIL OFL 1.1",
} as const;
export type PackLicence = keyof typeof PACK_LICENCES;

const MB = 1024 * 1024;
export const PACK_LIMITS = {
  archive: 400 * MB,
  manifest: 4 * MB,
  items: 2000,
  preview: 1 * MB,
  licenceText: 64 * 1024,
  drawing: 2 * MB,
  file: {
    picture: 30 * MB,
    illustration: 30 * MB,
    texture: 30 * MB,
    sound: 40 * MB,
    model: 80 * MB,
    light: 60 * MB,
    font: 20 * MB,
  } satisfies Record<PackKind, number>,
} as const;

/** Text shown to a person: no control, direction or other invisible characters. */
const line = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u);
export const PackIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(80);
export const PackVersionSchema = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
export const HashSchema = z.string().regex(/^[0-9a-f]{64}$/);

const file = (max: number) =>
  z.strictObject({ sha256: HashSchema, bytes: z.number().int().min(1).max(max) });
export type PackRef = { sha256: string; bytes: number };

const PackItemSchema = z
  .strictObject({
    id: PackIdSchema,
    kind: z.enum(PACK_KINDS),
    name: line(120),
    tags: z.array(line(40)).max(24),
    author: line(160),
    licence: z.enum(Object.keys(PACK_LICENCES) as [PackLicence, ...PackLicence[]]),
    /** The page where a person can check the licence. */
    source: z.url({ protocol: /^https$/ }).max(2000),
    /** The day it was fetched there. */
    retrieved: z.iso.date(),
    file: file(PACK_LIMITS.archive),
    preview: file(PACK_LIMITS.preview).optional(),
    licenceText: file(PACK_LIMITS.licenceText).optional(),
  })
  .refine((item) => item.file.bytes <= PACK_LIMITS.file[item.kind], "The file is too large")
  // The Open Font Licence must travel with the font.
  .refine((item) => item.licence !== "OFL-1.1" || item.licenceText, "The licence text is missing");
export type PackItem = z.infer<typeof PackItemSchema>;

export const PackManifestSchema = z
  .strictObject({
    format: z.literal(1),
    id: PackIdSchema,
    version: PackVersionSchema,
    name: line(60),
    /** All files together, each counted once. */
    bytes: z.number().int().min(1).max(PACK_LIMITS.archive),
    items: z.array(PackItemSchema).min(1).max(PACK_LIMITS.items),
  })
  .refine(
    (m) => new Set(m.items.map((i) => i.id)).size === m.items.length,
    "Two items share an id",
  );
export type PackManifest = z.infer<typeof PackManifestSchema>;

/** Every file an item brings. */
export const refsOf = (item: PackItem): PackRef[] =>
  [item.file, item.preview, item.licenceText].filter((ref) => ref !== undefined);
