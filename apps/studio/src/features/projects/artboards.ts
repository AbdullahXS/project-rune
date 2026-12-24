import {
  commit,
  createDocument,
  createId,
  type Operation,
  type RuneDocument,
  type VisualDNA,
} from "@rune/document";

export const ARTBOARD_PRESETS = [
  { id: "social", label: "Social post", width: 1080, height: 1080 },
  { id: "story", label: "Story", width: 1080, height: 1920 },
  { id: "slide", label: "Presentation 16:9", width: 1920, height: 1080 },
  { id: "a4", label: "A4 (96 dpi)", width: 794, height: 1123 },
] as const;

export const MAX_ARTBOARD = 10_000;
export const validSize = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_ARTBOARD;

/** The fixed-size section every new artboard page starts with. */
export function artboardSection(
  rootId: string,
  size: { width: number; height: number },
  background = "bg",
): Operation {
  return {
    type: "node.insert",
    params: {
      parentId: rootId,
      node: {
        type: "section",
        name: "Artboard",
        style: {
          base: {
            position: "relative",
            width: size.width,
            height: size.height,
            overflow: "hidden",
            backgroundColor: { token: `color.${background}` },
          },
        },
      },
    },
  };
}

export const backgroundToken = (doc: RuneDocument) =>
  Object.entries(doc.dna.color).find(([, c]) => c.role === "bg")?.[0] ??
  Object.keys(doc.dna.color)[0] ??
  "bg";

/** A new graphic project whose first page is an artboard. */
export function createGraphic(
  name: string,
  size: { width: number; height: number },
  dna?: VisualDNA,
  kind: "graphic" | "ui" = "graphic",
  first = kind === "ui" ? "Screen 1" : "Artboard",
): RuneDocument {
  const doc = createDocument({ name, kind, ...(dna && { dna }) });
  const page = doc.pages[doc.pageOrder[0]!]!;
  const result = commit(
    doc,
    [
      {
        type: "page.update",
        params: {
          pageId: page.id,
          name: first,
          artboard: size,
          position: { x: 0, y: 0 },
        },
      },
      artboardSection(page.rootId, size, backgroundToken(doc)),
    ],
    { actor: "user", ids: createId },
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
}
