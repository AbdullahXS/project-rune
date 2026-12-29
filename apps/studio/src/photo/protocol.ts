/** What the photo editor's screen and its worker say to each other. */

import type {
  Adjust,
  BlendMode,
  Editor,
  Filter,
  Histogram,
  Layer,
  Matrix,
  Rect,
  Space,
  Target,
  TextSpec,
} from "@rune/raster";
import type { OpenedPsd } from "@rune/raster/psd";

export interface Shown {
  /** Screen pixels per picture pixel. */
  zoom: number;
  /** Where the picture's corner lies on the screen, in screen pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Device pixels per screen pixel. */
  ratio: number;
}

export interface LayerInfo {
  id: string;
  name: string;
  kind: Layer["kind"];
  parent: string | null;
  depth: number;
  visible: boolean;
  opacity: number;
  blend: BlendMode | "pass-through";
  clipped: boolean;
  mask: { on: boolean } | null;
  adjust?: Adjust;
  filters?: Filter[];
  children?: number;
  /** A text layer: its words, and where they stand in the picture. `rough`: only stretched so far. */
  words?: { text: TextSpec; matrix: Matrix; rough: boolean };
  /** A layer with a picture of its own inside. */
  nested?: { width: number; height: number };
}

export interface PhotoState {
  width: number;
  height: number;
  /** From the top down, layers in groups right after their group. */
  layers: LayerInfo[];
  active: string;
  target: Target;
  history: { labels: string[]; at: number };
  selected: boolean;
  busy: Editor["busy"];
  bytes: { picture: number; history: number; cache: number };
  /** What draws large redraws. */
  drawnBy: string;
  /** What its pixels mean: Display P3 for photographs with more colours than sRGB. */
  space: Space;
  /** Some of it has 16 bits a channel. */
  fine: boolean;
  /** Names of the layers whose contents are open, from the outside in. */
  inside: string[];
}

/** Methods of the editor that the screen may call. */
export const COMMANDS = [
  "goTo",
  "undo",
  "redo",
  "colourAt",
  "choose",
  "addLayer",
  "addAdjust",
  "setFilters",
  "applyFilters",
  "setLayer",
  "removeLayers",
  "duplicate",
  "move",
  "group",
  "addGroup",
  "ungroup",
  "mergeDown",
  "flatten",
  "layerFromSelection",
  "addMask",
  "removeMask",
  "setMask",
  "selectShape",
  "selectPath",
  "selectAll",
  "selectNone",
  "selectInverse",
  "wand",
  "selectColours",
  "selectSubject",
  "changeSelection",
  "refineSelection",
  "selectLayer",
  "trace",
  "strokeStart",
  "strokeMove",
  "strokeEnd",
  "strokeCancel",
  "fill",
  "gradient",
  "bucket",
  "clear",
  "contentFill",
  "redEye",
  "extent",
  "placeStart",
  "place",
  "placeEnd",
  "nudge",
  "crop",
  "canvasSize",
  "imageSize",
  "turn",
  "setAdjust",
  "setText",
  "sharpenText",
  "nest",
] as const satisfies readonly (keyof Editor)[];
export type Command = (typeof COMMANDS)[number];

export interface Finished {
  /** Nothing differs from the untouched picture, so it needs no layers. */
  untouched: boolean;
  file: Blob;
  layers: Blob;
  width: number;
  height: number;
  /** The file holds Display P3 colours. */
  wide: boolean;
}
export type SaveKind = "png16" | "image/png" | "image/jpeg" | "image/webp" | "psd";

/** The worker's own work beside the editor's commands. */
export interface Jobs {
  open(original: Blob, layers: Blob | null, name: string): { message: string | null };
  /** The 16 bits of a developed photograph, once they are there. */
  refine(tiff: Blob): boolean;
  /** Another picture as a new layer. */
  placeFile(file: Blob, name: string): undefined;
  /** Replaces everything by the layers of a Photoshop file; says what was simplified. */
  openPsd(file: Blob): Pick<OpenedPsd, "kept" | "changes">;
  /** Opens the picture inside a layer by itself. */
  enter(id: string): undefined;
  /** Back out of it, with or without what was changed. */
  leave(keep: boolean): undefined;
  finish(): Finished;
  save(kind: SaveKind): { file: Blob; notes: string[] };
  /** Back to the untouched picture, as a step that can be undone. */
  startAgain(): undefined;
}

export type ToWorker =
  | { type: "screen"; canvas: OffscreenCanvas }
  | { type: "view"; view: Shown }
  /** Shows the untouched picture instead. */
  | { type: "compare"; on: boolean }
  | { type: "call"; id: number; name: Command | keyof Jobs; args: unknown[] };

export type FromWorker =
  /** `refused`: the message is meant for the person. */
  | { type: "done"; id: number; value: unknown }
  | { type: "failed"; id: number; message: string; refused: boolean }
  | { type: "state"; state: PhotoState }
  | { type: "progress"; share: number }
  | { type: "thumb"; id: string; of: Target; picture: ImageBitmap }
  | { type: "histogram"; histogram: Histogram }
  /** Pieces of the selection's edge, x1 y1 x2 y2, in pixels of `scale` picture pixels each. */
  | { type: "ants"; edges: Int32Array; at: Rect; scale: number }
  /** Everything on the screen is up to date. */
  | { type: "settled" };
