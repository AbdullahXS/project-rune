import {
  type Asset,
  createId,
  type ImageAsset,
  type NodeSpec,
  type Operation,
  type VectorAsset,
  type VideoAsset,
} from "@rune/document";
import { createShape } from "@rune/graphics";
import { importFilm } from "../features/assets/film-still.ts";
import { IMAGE_ACCEPT, type ImportResult, importImage } from "../features/assets/import.ts";
import { looksLikeMedia } from "../features/assets/sniff.ts";
import { getPlatform } from "../platform/index.ts";
import type { EditorStore, Tool } from "../store/editor-store.ts";
import { getBridge } from "./bridge.ts";
import { flows } from "./canvas/gestures.ts";
import { isLiveKind, type LiveShape, shapeAsset } from "./canvas/live-shape.ts";
import { lookOf, toolState } from "./canvas/tool-state.ts";
import { isHelper } from "./canvas/tools.ts";
import { run, styleOp } from "./commands.ts";
import type { Point, Rect } from "./geometry/rect.ts";
import { newFilm } from "./picture/film-model.ts";
import { viewArtboard, viewRootId } from "./selection.ts";
import { placeForNew, placeInSlot } from "./structure.ts";

export type InsertKind = Exclude<Tool, "select" | "hand" | "scale" | "zoom" | "eyedropper">;

export const DEFAULT_SIZE: Record<InsertKind, { w: number; h: number }> = {
  text: { w: 240, h: 32 },
  frame: { w: 240, h: 160 },
  rectangle: { w: 160, h: 120 },
  ellipse: { w: 120, h: 120 },
  line: { w: 200, h: 12 },
  arrow: { w: 200, h: 12 },
  polygon: { w: 120, h: 120 },
  star: { w: 120, h: 120 },
  pencil: { w: 160, h: 120 },
  section: { w: 1440, h: 320 },
  shape: { w: 120, h: 120 },
  image: { w: 320, h: 220 },
  button: { w: 140, h: 44 },
  divider: { w: 240, h: 1 },
};

export interface Placement {
  /** Container under the pointer (a section or frame), or null for the view itself. */
  containerId: string | null;
  /** Child position for flow layouts. */
  index?: number;
  /** With an instance as the container: the slot. */
  fills?: string;
  /** Page coordinates; for freeform pages this becomes left/top. */
  at: Point;
  /** Set when the user dragged out a size. */
  size?: { w: number; h: number };
}

/** The shape a tool places without dragging, with the settings of the tool. */
function defaultShape(store: EditorStore, kind: InsertKind): VectorAsset {
  const { w, h } = DEFAULT_SIZE[kind];
  const s = toolState.getState();
  const shape: LiveShape = !isLiveKind(kind)
    ? { kind: "rectangle", radius: 0 }
    : kind === "rectangle"
      ? { kind, radius: s.radius }
      : kind === "ellipse"
        ? { kind }
        : kind === "polygon"
          ? { kind, sides: s.sides }
          : kind === "star"
            ? { kind, points: s.points, inner: s.inner }
            : { kind, from: { x: 0, y: 0.5 }, to: { x: 1, y: 0.5 } };
  return shapeAsset(shape, w, h, lookOf(store.getState().doc, kind));
}

function specFor(
  store: EditorStore,
  kind: InsertKind,
  assetId: string | null,
): { spec: NodeSpec; asset?: Asset } {
  const dna = store.getState().doc.dna;
  const colorByRole = (role: string) =>
    Object.entries(dna.color).find(([, c]) => c.role === role)?.[0];
  const accent = colorByRole("accent") ?? Object.keys(dna.color)[0] ?? "accent";
  const style = (base: Record<string, unknown>) => ({ base });
  switch (kind) {
    case "text":
      return {
        spec: {
          type: "text",
          props: { text: "Text" },
          style: style({
            ...(dna.text.body && { textStyle: { token: "text.body" } }),
            ...(toolState.getState().textSize && { fontSize: toolState.getState().textSize }),
          }),
        },
      };
    case "frame":
      return { spec: { type: "frame", style: style({ minHeight: 80 }) } };
    case "section":
      return { spec: { type: "section", style: style({ minHeight: DEFAULT_SIZE.section.h }) } };
    case "button":
      return {
        spec: {
          type: "button",
          props: { label: "Button" },
          style: style({
            backgroundColor: { token: `color.${accent}` },
            ...(colorByRole("on-accent") && {
              color: { token: `color.${colorByRole("on-accent")}` },
            }),
            paddingTop: 10,
            paddingBottom: 10,
            paddingLeft: 18,
            paddingRight: 18,
            borderWidth: 0,
            borderRadius: 8,
          }),
        },
      };
    case "divider":
      return { spec: { type: "divider" } };
    case "image":
      return {
        spec: { type: "image", props: { assetId }, style: style({ objectFit: "cover" }) },
      };
    default: {
      const asset =
        kind === "shape"
          ? createShape(store.getState().shapeId, undefined, {
              fill: lookOf(store.getState().doc, kind).fill,
            })
          : defaultShape(store, kind);
      return {
        spec: { type: "vector", name: asset.name, props: { assetId: asset.id } },
        asset,
      };
    }
  }
}

export function insertNode(
  store: EditorStore,
  kind: InsertKind,
  place: Placement,
  options: {
    assetId?: string | null;
    assetOps?: Operation[];
    /** Artwork to place instead of the drawn shape; added to the project in the same step. */
    vector?: Asset;
    /** What it shows, for people who cannot see it. */
    label?: string;
    /** More properties of the new element, such as a form of a frame. */
    props?: Record<string, unknown>;
    name?: string;
    /** Style of its own; its height then follows from what is in it. */
    base?: Record<string, unknown>;
  } = {},
): string | null {
  const state = store.getState();
  const freeform = Boolean(viewArtboard(state));
  const bridge = getBridge(store);
  const drawn = specFor(store, kind, options.assetId ?? null);
  const asset = options.vector ?? drawn.asset;
  const spec: NodeSpec = options.vector
    ? { type: "vector", name: options.vector.name, props: { assetId: options.vector.id } }
    : drawn.spec;
  const ops: Operation[] = [...(options.assetOps ?? [])];
  // Artwork that is already in the project is shared, not added again.
  if (asset && !state.doc.assets[asset.id]) {
    ops.push({ type: "asset.add", params: { asset } });
  }

  const id = createId("n");
  const free = kind !== "section" && !place.containerId;
  const beside = free ? placeInSlot(state) : null;
  const near = beside ?? (free ? placeForNew(state, [spec.type]) : null);
  const fills = place.fills ?? beside?.fills;
  const containerId =
    kind === "section" ? viewRootId(state) : (place.containerId ?? near?.parentId ?? null);
  const flowing = !freeform || kind === "section" || Boolean(fills) || flows(store, containerId);
  // Free elements go on top; in a flow, what a form or a table cannot take goes right after it.
  const index = place.index ?? (flowing ? near?.index : undefined);
  const size = place.size ?? DEFAULT_SIZE[kind];
  const sized = Boolean(place.size);
  const shape = Boolean(asset);
  const base: Record<string, unknown> = { ...spec.style?.base };
  if (!flowing) {
    const origin = (containerId && bridge?.rect(containerId)) || { x: 0, y: 0 };
    base.position = "absolute";
    base.left = Math.round(place.at.x - origin.x);
    base.top = Math.round(place.at.y - origin.y);
    // A clicked text is as wide as its words.
    if (kind !== "divider" && (kind !== "text" || sized)) base.width = Math.round(size.w);
    // Text and buttons take their height from their content unless it was dragged out.
    if (shape || kind === "frame" || kind === "image" || (sized && kind !== "divider")) {
      base.height = Math.round(size.h);
      delete base.minHeight;
    }
  } else if (shape || kind === "image") {
    base.width = Math.round(size.w);
    base.height = Math.round(size.h);
  } else if (sized && (kind === "frame" || kind === "section")) {
    base.minHeight = Math.round(size.h);
  }
  if (options.base) {
    delete base.height;
    delete base.minHeight;
    Object.assign(base, options.base);
  }
  const node: NodeSpec = {
    ...spec,
    ...(options.name && { name: options.name }),
    ...(fills && { fills }),
    ...(options.props && { props: { ...spec.props, ...options.props } as never }),
    id,
    style: { base: base as never },
    // A picture is described by its alt text; everything else by its label.
    ...(options.label && {
      a11y: kind === "image" ? { alt: options.label } : { label: options.label },
    }),
  };

  if (containerId) {
    const container = state.doc.nodes[containerId]!;
    const position = container.style.base.position;
    // Absolute children are placed against their container, so it must establish a box.
    if (!flowing && (position === undefined || position === "static")) {
      ops.push(styleOp(store, containerId, { position: "relative" }));
    }
    ops.push({
      type: "node.insert",
      params: {
        parentId: containerId,
        ...(index !== undefined && { index }),
        node,
      },
    });
  } else {
    // An empty page: content needs a section to live in.
    const artboard = viewArtboard(state);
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
  if (!run(store, ops, `Insert ${kind}`)) return null;
  store.getState().select(id);
  if (!store.getState().toolLocked) store.getState().setTool("select");
  return id;
}

/** Imports image files, and films with a picture of theirs, and places them as nodes. Returns messages for files that failed or changed. */
export async function insertImageFiles(
  store: EditorStore,
  files: readonly File[],
  place: Placement,
): Promise<string[]> {
  const errors: string[] = [];
  let offset = 0;
  for (const file of files) {
    const moves = looksLikeMedia(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    const result: ImportResult<ImageAsset> & { film?: VideoAsset } = await (moves
      ? importFilm(file)
      : importImage(file));
    if (!result.ok) {
      errors.push(result.message);
      continue;
    }
    if (result.note) errors.push(result.note);
    const { asset, film } = result;
    const k = Math.min(1, 480 / Math.max(asset.storage.width, asset.storage.height));
    const size = place.size ?? {
      w: Math.round(asset.storage.width * k),
      h: Math.round(asset.storage.height * k),
    };
    const id = insertNode(
      store,
      "image",
      { ...place, size, at: { x: place.at.x + offset, y: place.at.y + offset } },
      {
        assetId: asset.id,
        assetOps: [asset, ...(film ? [film] : [])].map((a) => ({
          type: "asset.add",
          params: { asset: a },
        })),
        ...(film && { name: film.name, props: { film: newFilm(film.id) } }),
      },
    );
    if (!id) errors.push(`${file.name}: could not be placed here.`);
    offset += 24;
  }
  return errors;
}

/** Where keyboard insertion and paste land: the middle of what is visible. */
export function centrePlacement(store: EditorStore, kind: InsertKind, rect?: Rect): Placement {
  const centre = rect
    ? { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }
    : (getBridge(store)?.viewCentre() ?? { x: 0, y: 0 });
  const size = DEFAULT_SIZE[kind];
  return { containerId: null, at: { x: centre.x - size.w / 2, y: centre.y - size.h / 2 } };
}

/** The keyboard way to use an armed tool: places it in the middle of the view. */
export function placeArmedTool(store: EditorStore): boolean {
  const { tool } = store.getState();
  if (isHelper(tool) || tool === "pencil") return false;
  const place = centrePlacement(store, tool);
  if (tool !== "image") {
    insertNode(store, tool, place);
  } else {
    void getPlatform()
      .files.open(IMAGE_ACCEPT)
      .then(async (file) => {
        if (file) await insertImageFiles(store, [file], place);
        store.getState().setTool("select");
      });
  }
  return true;
}

/** Places ready-made artwork (a library shape or icon) in the middle of the view. */
export function placeArtwork(store: EditorStore, asset: VectorAsset): string | null {
  const [, , w, h] = asset.viewBox;
  // Icons are drawn on a 24px grid and would arrive tiny.
  const k = Math.min(1, 320 / Math.max(w, h, 1)) * (Math.max(w, h) <= 48 ? 4 : 1);
  const at = centrePlacement(store, "rectangle");
  return insertNode(
    store,
    "rectangle",
    { ...at, size: { w: Math.round(w * k) || 1, h: Math.round(h * k) || 1 } },
    { vector: asset },
  );
}

/** The pen: an empty drawing on the page, opened in the vector editor ready to draw. */
export function startDrawing(store: EditorStore): void {
  const asset: VectorAsset = {
    id: createId("a"),
    kind: "vector",
    name: "Drawing",
    viewBox: [0, 0, 400, 300],
    nodes: {},
    rootIds: [],
    origin: "drawn",
  };
  if (placeArtwork(store, asset)) store.getState().editVector(asset.id);
}
