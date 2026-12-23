/** Turns the choices of the New project dialog into a document. */
import { createDocument, type RuneDocument } from "@rune/document";
import { createFromTemplate } from "@rune/patterns";
import { getEntry, LOOKS, type ProjectKind } from "@rune/patterns/catalog";
import { buildDNA, type LookOptions, resolveTheme } from "@rune/patterns/theme";
import { createGraphic } from "./artboards.ts";

export const BLANK = "blank";

export interface BuildInput extends LookOptions {
  kind: ProjectKind;
  /** A catalogue id, or `BLANK`. */
  templateId: string;
  name: string;
  size?: { width: number; height: number } | undefined;
  include?: readonly string[] | undefined;
}

/** Builders for app screens and graphics load the first time they are needed. */
const loadUi = () => import("@rune/patterns/ui");
const loadGraphic = () => import("@rune/patterns/graphic");

export const hasLook = (o: LookOptions) => Boolean(o.paletteId || o.pairingId || o.kit || o.mode);

export async function buildProject(input: BuildInput): Promise<RuneDocument> {
  const { kind, templateId, name } = input;
  if (templateId !== BLANK) {
    if (getEntry(templateId)?.kind !== kind) throw new Error(`Unknown template "${templateId}"`);
    if (kind === "website") return createFromTemplate(templateId, input);
    if (kind === "ui") return (await loadUi()).createUiProject(templateId, input);
    return (await loadGraphic()).createGraphicProject(templateId, input);
  }
  // A blank project keeps the neutral default identity unless a look was chosen.
  const dna = hasLook(input) ? buildDNA(resolveTheme(LOOKS.neutral, input)) : undefined;
  if (kind === "website") return createDocument({ name, kind, ...(dna && { dna }) });
  if (!input.size) throw new Error("A size is required");
  return createGraphic(name, input.size, dna, kind);
}
