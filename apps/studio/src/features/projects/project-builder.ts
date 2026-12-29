/** Turns the choices of the New project dialog into a document. */
import {
  commit,
  createDocument,
  createId,
  type Operation,
  type RuneDocument,
  type VectorAsset,
} from "@rune/document";
import { createFromTemplate } from "@rune/patterns";
import { getEntry, LOOKS, type ProjectKind } from "@rune/patterns/catalog";
import { buildDNA, type LookOptions, resolveTheme } from "@rune/patterns/theme";
import { isSample } from "../../create/sample-ids.ts";
import { type WorkspaceId, workspaceInfo } from "../../workspaces/registry.ts";
import { setupOf } from "../../workspaces/setup.ts";
import { createGraphic } from "./artboards.ts";

export const BLANK = "blank";

export interface BuildInput extends LookOptions {
  /** Kept in the project; it decides tools, sizes and where the project opens. */
  workspace?: WorkspaceId | undefined;
  kind: ProjectKind;
  /** A catalogue id, or `BLANK`. */
  templateId: string;
  name: string;
  size?: { width: number; height: number } | undefined;
  include?: readonly string[] | undefined;
  /** Films only. */
  fps?: number | undefined;
  seconds?: number | undefined;
}

/** Builders for app screens and graphics load the first time they are needed. */
const loadUi = () => import("@rune/patterns/ui");
const loadGraphic = () => import("@rune/patterns/graphic");
const loadFilms = () => import("./films.ts");

export const hasLook = (o: LookOptions) => Boolean(o.paletteId || o.pairingId || o.kit || o.mode);

/** An empty drawing over the whole artboard, so that a drawing workspace starts with the pen. */
function withDrawing(doc: RuneDocument, name: string): RuneDocument {
  const page = doc.pages[doc.pageOrder[0] as string];
  const section = page && doc.nodes[page.rootId]?.children[0];
  if (!page?.artboard || !section) return doc;
  const { width, height } = page.artboard;
  const asset: VectorAsset = {
    id: createId("a"),
    kind: "vector",
    name,
    viewBox: [0, 0, width, height],
    nodes: {},
    rootIds: [],
    origin: "drawn",
  };
  return applied(doc, [
    { type: "asset.add", params: { asset } },
    {
      type: "node.insert",
      params: {
        parentId: section,
        node: {
          type: "vector",
          name,
          props: { assetId: asset.id },
          style: { base: { position: "absolute", left: 0, top: 0, width, height } },
        },
      },
    },
  ]);
}

function applied(doc: RuneDocument, ops: Operation[]): RuneDocument {
  const result = commit(doc, ops, { actor: "user", ids: createId });
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
}

async function build(input: BuildInput): Promise<RuneDocument> {
  const { kind, templateId, name } = input;
  const setup = input.workspace && setupOf(input.workspace);
  const entry = templateId === BLANK ? undefined : getEntry(templateId);
  if (templateId !== BLANK && entry?.kind !== kind)
    throw new Error(`Unknown template "${templateId}"`);
  if (entry && isSample(entry.id))
    return (await import("../../create/samples.ts")).sampleFilm(
      entry.id,
      name,
      resolveTheme(entry.look, input),
    );
  if (entry?.seconds || (setup && setup.film && !entry)) {
    if (!input.size) throw new Error("A size is required");
    return (await loadFilms()).buildFilm(input, input.size);
  }
  if (entry) {
    if (kind === "website") return createFromTemplate(templateId, input);
    if (kind === "ui") return (await loadUi()).createUiProject(templateId, input);
    return (await loadGraphic()).createGraphicProject(templateId, input);
  }
  // A blank project keeps the neutral default identity unless a look was chosen.
  const dna = hasLook(input) ? buildDNA(resolveTheme(LOOKS.neutral, input)) : undefined;
  if (kind === "website") return createDocument({ name, kind, ...(dna && { dna }) });
  if (!input.size) throw new Error("A size is required");
  const one = setup?.page.one ?? "Page";
  const first = one === "Page" ? "Artboard" : one === "Artboard" ? one : `${one} 1`;
  const doc = createGraphic(name, input.size, dna, kind, first);
  const opens = input.workspace && workspaceInfo(input.workspace)?.opens;
  if (opens !== "vector") return doc;
  return withDrawing(doc, input.workspace === "logo" ? "Logo" : "Drawing");
}

export async function buildProject(input: BuildInput): Promise<RuneDocument> {
  const doc = await build(input);
  if (!input.workspace) return doc;
  return applied(doc, [{ type: "meta.update", params: { workspace: input.workspace } }]);
}
