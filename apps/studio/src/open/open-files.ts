/**
 * The one way in for files that are dropped, pasted or chosen, on a page and on the start page.
 * Returns what could not be opened, in words for the person. Designs (SVG, Photoshop, PDF) end with
 * a report of their own instead.
 */
import { navigate } from "../app/router.ts";
import type { Placement } from "../editor/insert.ts";
import { importProject } from "../features/project-files.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { DESIGN_ACCEPT, type DesignKind, designKind } from "./kind.ts";

const PICTURES = [".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".dng"];

/** What the start page offers to open. */
export const START_IMPORT = {
  label: "Import .rune, PSD, PDF, SVG",
  accept: [".rune", ...DESIGN_ACCEPT, ...PICTURES],
};
/** The same on a page, where a project cannot be opened into another. */
export const PAGE_IMPORT = {
  label: "Import",
  accept: [...DESIGN_ACCEPT, ...PICTURES, ".mp4", ".webm"],
};

/** An open project, and the place on its page. */
export interface OpenOnPage {
  store: EditorStore;
  place: Placement;
}

const endsWith = (file: File, ends: readonly string[]) =>
  ends.some((end) => file.name.toLowerCase().endsWith(end));

type Design = { file: File; kind: DesignKind | { reason: string } };
async function sorted(files: readonly File[]): Promise<{ designs: Design[]; others: File[] }> {
  const designs: Design[] = [];
  const others: File[] = [];
  for (const file of files) {
    const kind = endsWith(file, [".rune"]) ? null : await designKind(file);
    if (kind) designs.push({ file, kind });
    else others.push(file);
  }
  return { designs, others };
}

/** The reading of designs is loaded when the first one comes. */
async function tools() {
  const [{ openHost }, { importDesign, showReport }] = await Promise.all([
    import("./host.tsx"),
    import("./flow.ts"),
  ]);
  openHost();
  return { importDesign, showReport };
}

async function ontoPage(designs: readonly Design[], { store, place }: OpenOnPage): Promise<void> {
  const { importDesign } = await tools();
  const { asElement, asPages } = await import("./place.ts");
  const { getView } = await import("../editor/canvas/view.ts");
  for (const { file, kind } of designs) {
    await importDesign(file, kind, async (read, onProgress) => {
      if (read.format === "svg") {
        const { nodeId, ...rest } = await asElement(store, read, place, onProgress);
        return { ...rest, onShow: () => store.getState().select(nodeId) };
      }
      const { pageIds, ...rest } = await asPages(store, read, onProgress);
      return {
        ...rest,
        onShow: () => {
          const [first] = pageIds;
          if (!first || !store.getState().doc.pages[first]) return;
          store.getState().setActivePage(first);
          // After the canvas has turned to it.
          requestAnimationFrame(() => getView(store)?.fit());
        },
      };
    });
  }
}

/** Each design becomes a project of its own. Returns the last one. */
async function asProjects(designs: readonly Design[]): Promise<string | null> {
  const { importDesign } = await tools();
  const { asProject } = await import("./place.ts");
  let opened: string | null = null;
  for (const { file, kind } of designs) {
    await importDesign(file, kind, async (read, onProgress) => {
      const { id, ...rest } = await asProject(read, onProgress);
      opened = id;
      return rest;
    });
  }
  return opened;
}

/** Without `page` each file becomes a project of its own, and the last one opens. */
export async function openFiles(files: readonly File[], page?: OpenOnPage): Promise<string[]> {
  const { designs, others } = await sorted(files);
  if (page) {
    const problems = others.length > 0 ? await picturesOnto(others, page) : [];
    if (designs.length > 0) await ontoPage(designs, page);
    return problems;
  }
  const problems: string[] = [];
  let opened: string | null = null;
  const pictures: File[] = [];
  for (const file of others) {
    if (!endsWith(file, [".rune"])) {
      pictures.push(file);
      continue;
    }
    const result = await importProject(file);
    if (result.ok) opened = result.id;
    else problems.push(`Could not import "${file.name}". ${result.message}`);
  }
  if (pictures.length > 0) {
    const { picturesAsProject } = await import("./pictures.ts");
    const made = await picturesAsProject(pictures);
    if (made.id) opened = made.id;
    problems.push(...made.problems);
  }
  if (designs.length > 0) opened = (await asProjects(designs)) ?? opened;
  // With a problem to read, the start page stays; the project is in its list.
  if (opened && problems.length === 0) navigate({ name: "editor", id: opened });
  return problems;
}

async function picturesOnto(files: File[], { store, place }: OpenOnPage): Promise<string[]> {
  // Only there: the start page loads without the editor.
  const [{ insertImageFiles }, { FONT_ACCEPT }] = await Promise.all([
    import("../editor/insert.ts"),
    import("../features/assets/import.ts"),
  ]);
  // Fonts are not placed; they are added in the design system.
  const placed = files.filter((f) => !endsWith(f, FONT_ACCEPT));
  return insertImageFiles(store, placed, place);
}
