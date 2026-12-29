/** Puts what was read into a project: stores the pictures, finds the fonts, makes the elements. */
import {
  type Asset,
  commit,
  createDocument,
  createId,
  type ImageAsset,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import {
  type BuildContext,
  elementOf,
  every,
  type ImportedPage,
  missingNote,
  pageOps,
} from "@rune/import";
import { scaled } from "@rune/import/svg";
import { getBridge } from "../editor/bridge.ts";
import { flows } from "../editor/canvas/gestures.ts";
import { run, styleOp } from "../editor/commands.ts";
import { FRAME_GAP } from "../editor/frames/layout.ts";
import type { Placement } from "../editor/insert.ts";
import { freeSlug } from "../editor/pages/page-commands.ts";
import { viewArtboard, viewRootId } from "../editor/selection.ts";
import { importImage } from "../features/assets/import.ts";
import { getPlatform } from "../platform/index.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { chooseFonts, type Fonts } from "./fonts.ts";
import type { PackedPicture, ReadFile } from "./protocol.ts";
import { NotOpened } from "./reader.ts";

/** Steps of one change; the project takes 10,000 at once. */
const AT_ONCE = 5000;

export interface Placed {
  /** What to add to the report. */
  changed: string[];
  dropped: string[];
}

async function stored(picture: PackedPicture, name: string): Promise<ImageAsset | string> {
  const made = await importImage(new File([picture.file], name, { type: picture.file.type }), {
    // A layer keeps every pixel it has.
    whole: true,
  });
  if (!made.ok) return made.message;
  if (!picture.layers) return made.asset;
  const mime = "application/vnd.rune.layers" as const;
  const { sha256, size } = await getPlatform().blobs.putFile(picture.layers, mime);
  return {
    ...made.asset,
    layers: { key: `local/${sha256}`, sha256, bytes: size, mime, original: made.asset.storage },
  };
}

interface Ready {
  context: BuildContext;
  fonts: Fonts;
  assets: Asset[];
  changed: string[];
  dropped: string[];
}

async function prepare(
  file: ReadFile,
  doc: RuneDocument,
  onProgress: (share: number) => void,
): Promise<Ready> {
  const names = new Map<string, string>();
  for (const page of file.pages) {
    for (const part of every(page.parts)) {
      if (part.kind === "picture" && !names.has(part.picture)) {
        names.set(part.picture, part.name || file.name);
      }
    }
  }
  const pictures = new Map<string, ImageAsset>();
  for (const picture of file.pictures) {
    const made = await stored(picture, names.get(picture.key) ?? file.name);
    if (typeof made !== "string") pictures.set(picture.key, made);
    onProgress((pictures.size + 1) / (file.pictures.length + 1));
  }
  const fonts = await chooseFonts(file.pages, doc.dna);
  return {
    context: { pictures, font: fonts.font },
    fonts,
    assets: [...pictures.values()],
    changed: fonts.notes.length > 0 ? [`Fonts: ${fonts.notes.join(", ")}`] : [],
    dropped: [],
  };
}

const chunks = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );
const addAssets = (assets: readonly Asset[]): Operation[] =>
  assets.map((asset) => ({ type: "asset.add", params: { asset } }));

/** All pages of the file, one after the other. */
function pagesOps(
  doc: RuneDocument,
  pages: readonly ImportedPage[],
  ready: Ready,
  position?: (i: number) => { x: number; y: number },
): { ops: Operation[]; ids: string[] } {
  const ops: Operation[] = [...ready.fonts.ops, ...addAssets(ready.assets)];
  const ids: string[] = [];
  let missing = 0;
  // Slugs already given have to count as taken.
  let names = doc;
  pages.forEach((page, i) => {
    const slug = freeSlug(names, page.name);
    const at = position?.(i);
    const made = pageOps(page, ready.context, { slug, ...(at && { position: at }) });
    names = {
      ...names,
      pages: {
        ...names.pages,
        [made.pageId]: { id: made.pageId, name: page.name, slug, rootId: "" },
      },
    };
    missing += made.missing;
    ids.push(made.pageId);
    ops.push(...made.ops);
  });
  if (missing > 0) ready.dropped.push(missingNote(missing));
  return { ops, ids };
}

/** A project of its own. Returns its id. */
export async function asProject(
  file: ReadFile,
  onProgress: (share: number) => void,
): Promise<Placed & { id: string }> {
  const release = getPlatform().blobs.holdForEditor();
  try {
    let doc = createDocument({ name: file.name.slice(0, 120) || "Imported", kind: "graphic" });
    const first = doc.pageOrder[0] as string;
    const ready = await prepare(file, doc, onProgress);
    const columns = Math.ceil(Math.sqrt(file.pages.length));
    const cell = {
      x: Math.max(...file.pages.map((p) => p.width)) + FRAME_GAP,
      y: Math.max(...file.pages.map((p) => p.height)) + FRAME_GAP,
    };
    const { ops } = pagesOps(doc, file.pages, ready, (i) => ({
      x: (i % columns) * cell.x,
      y: Math.floor(i / columns) * cell.y,
    }));
    ops.push({ type: "page.delete", params: { pageId: first } });
    for (const some of chunks(ops, AT_ONCE)) {
      const made = commit(doc, some, { actor: "user", ids: createId });
      if (!made.ok) throw new Error(made.error.message);
      doc = made.doc;
    }
    await getPlatform().projects.put(doc);
    return { id: doc.id, changed: ready.changed, dropped: ready.dropped };
  } finally {
    release();
  }
}

function change(store: EditorStore, ops: Operation[], label: string): void {
  // One step back for the person, however many it takes here.
  const key = ops.length > AT_ONCE ? `import:${createId("n")}` : undefined;
  for (const some of chunks(ops, AT_ONCE)) {
    if (!run(store, some, label, key)) throw new NotOpened("It could not be placed here.");
  }
}

/** New pages beside those that are there. */
export async function asPages(
  store: EditorStore,
  file: ReadFile,
  onProgress: (share: number) => void,
): Promise<Placed & { pageIds: string[] }> {
  const ready = await prepare(file, store.getState().doc, onProgress);
  const { ops, ids } = pagesOps(store.getState().doc, file.pages, ready);
  change(store, ops, `Import ${file.name}`);
  return { pageIds: ids, changed: ready.changed, dropped: ready.dropped };
}

const smaller = (page: ImportedPage, k: number): ImportedPage => ({
  ...page,
  width: page.width * k,
  height: page.height * k,
  parts: page.parts.map((p) => scaled(p, k)),
});

/** One element on the page that is open. */
export async function asElement(
  store: EditorStore,
  file: ReadFile,
  place: Placement,
  onProgress: (share: number) => void,
): Promise<Placed & { nodeId: string }> {
  let page = file.pages[0];
  if (!page) throw new NotOpened("There is nothing in this file.");
  const ready = await prepare(file, store.getState().doc, onProgress);
  const state = store.getState();
  const artboard = viewArtboard(state);
  const room = { w: artboard?.width ?? 1200, h: artboard?.height ?? 1200 };
  const k = Math.min(1, room.w / page.width, room.h / page.height);
  if (k < 1) page = smaller(page, k);
  const made = elementOf(page, ready.context);
  if (!made) throw new NotOpened("There is nothing in this file that can be shown.");
  if (made.missing > 0) ready.dropped.push(missingNote(made.missing));

  // Gone meanwhile, or never there: the page itself.
  let parentId = place.containerId && state.doc.nodes[place.containerId] ? place.containerId : null;
  const flowing = parentId !== null && flows(store, parentId);
  parentId ??= firstSection(state.doc, viewRootId(state));
  const ops: Operation[] = [...ready.fonts.ops, ...addAssets([...ready.assets, ...made.assets])];
  const nodeId = made.node.id as string;
  const { left: _l, top: _t, position: _p, ...look } = made.node.style?.base ?? {};
  const size = { width: Math.round(made.width), height: Math.round(made.height) };
  const origin = (parentId && getBridge(store)?.rect(parentId)) || { x: 0, y: 0 };
  // The point under the pointer is the middle; in a page it never starts outside.
  const inside = (at: number, length: number, all: number) =>
    Math.round(Math.max(0, Math.min(at - length / 2, Math.max(0, all - length))));
  const node = {
    ...made.node,
    style: {
      base: {
        ...look,
        ...size,
        ...(flowing || !artboard
          ? { position: "relative" as const }
          : {
              position: "absolute" as const,
              left: inside(place.at.x, size.width, artboard.width) - Math.round(origin.x),
              top: inside(place.at.y, size.height, artboard.height) - Math.round(origin.y),
            }),
      },
    },
  };
  // Text keeps the height and width its words ask for.
  if (node.type === "text") {
    delete (node.style.base as { height?: number }).height;
    if (made.node.style?.base?.width === undefined) {
      delete (node.style.base as { width?: number }).width;
    }
  }
  if (parentId) {
    const position = state.doc.nodes[parentId]?.style.base.position;
    if (!flowing && (position === undefined || position === "static")) {
      ops.push(styleOp(store, parentId, { position: "relative" }));
    }
    const index = parentId === place.containerId ? place.index : undefined;
    ops.push({
      type: "node.insert",
      params: { parentId, node, ...(index !== undefined && { index }) },
    });
  } else {
    ops.push({
      type: "node.insert",
      params: {
        parentId: viewRootId(state),
        node: {
          type: "section",
          ...(artboard && {
            style: {
              base: { position: "relative", width: artboard.width, height: artboard.height },
            },
          }),
          children: [node],
        },
      },
    });
  }
  for (const id of made.locked) {
    ops.push({ type: "node.setLocked", params: { nodeId: id, locked: true } });
  }
  change(store, ops, `Import ${file.name}`);
  store.getState().select(nodeId);
  return { nodeId, changed: ready.changed, dropped: ready.dropped };
}

const firstSection = (doc: RuneDocument, rootId: string): string | null =>
  doc.nodes[rootId]?.children.find((id) => doc.nodes[id]?.type === "section") ?? null;
