import { type VisualDNA, VisualDNASchema } from "@rune/document";
import { z } from "zod";
import type { BrandKit } from "../../platform/index.ts";

/** `.runekit` files are small JSON documents; anything bigger is not a kit. */
export const KIT_MAX_BYTES = 256 * 1024;
export const KIT_EXTENSION = ".runekit";

const KitNameSchema = z.string().trim().min(1).max(80);

export const KitFileSchema = z.strictObject({
  format: z.literal("runekit"),
  version: z.literal(1),
  name: KitNameSchema,
  dna: VisualDNASchema,
});

export type ParsedKit = { ok: true; name: string; dna: VisualDNA } | { ok: false; error: string };

export function serializeKit(kit: Pick<BrandKit, "name" | "dna">): string {
  const file: z.infer<typeof KitFileSchema> = {
    format: "runekit",
    version: 1,
    name: kit.name,
    dna: kit.dna,
  };
  return JSON.stringify(file, null, 2);
}

export const kitFileName = (name: string): string =>
  `${
    name
      .replace(/[^A-Za-z0-9-_ ]+/g, "")
      .trim()
      .replace(/\s+/g, "-") || "brand-kit"
  }${KIT_EXTENSION}`;

/** Validates untrusted `.runekit` text. Never throws. */
export function parseKitFile(text: string, byteLength = new Blob([text]).size): ParsedKit {
  if (byteLength > KIT_MAX_BYTES) {
    return {
      ok: false,
      error: `This file is ${Math.ceil(byteLength / 1024)} KB. A brand kit is at most ${KIT_MAX_BYTES / 1024} KB.`,
    };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "This is not a valid brand kit: the file is not JSON." };
  }
  const result = KitFileSchema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? ` (at ${issue.path.join(".")})` : "";
    return {
      ok: false,
      error: `This is not a valid brand kit: ${issue?.message ?? "unknown problem"}${where}.`,
    };
  }
  return { ok: true, name: result.data.name, dna: result.data.dna };
}

export function createKit(
  name: string,
  dna: VisualDNA,
  now: Date = new Date(),
  id: string = crypto.randomUUID(),
): BrandKit {
  const at = now.toISOString();
  // Deep copy and drop any link to a previous kit: a kit describes a look, not a sync target.
  const { source: _source, ...rest } = structuredClone(dna);
  return {
    id,
    name: name.trim().slice(0, 80) || "Untitled kit",
    dna: rest,
    createdAt: at,
    updatedAt: at,
  };
}

/** Storage is a trust boundary: re-validate before applying a stored kit. */
export function validKitDna(kit: BrandKit): ParsedKit {
  const r = VisualDNASchema.safeParse(kit.dna);
  return r.success
    ? { ok: true, name: kit.name, dna: r.data }
    : { ok: false, error: "This saved kit is damaged and cannot be applied." };
}
