import type { RuneDocument, Vec3 } from "@rune/document";
import type { Mesh } from "@rune/mesh";
import type { SceneFrame } from "@rune/motion";
import type { SceneGuides } from "./scene/guides.ts";
import type { SceneBox, SceneRay } from "./scene/pick.ts";
import type { Body } from "./scene/solids/meshes.ts";
import type { TraceOptions } from "./trace/options.ts";

export type { TraceOptions } from "./trace/options.ts";

/** What the host gives the renderer. Everything is local; nothing here may need a paid service. */
export interface RenderAssets {
  /** Bytes of a stored picture, or null when it is not on this device. */
  image(assetId: string): Promise<Blob | null>;
  /**
   * A stored video or sound file, or null when it is not on this device. It is read in pieces, so
   * a Blob backed by disk stays there. A host without it has no footage or sound.
   */
  media?(assetId: string): Promise<Blob | null>;
  /**
   * A small stand-in made by `makeProxy`, shown instead of the footage; null for the footage itself.
   * Only a preview's host has this: an export reads the originals.
   */
  proxy?(assetId: string): Promise<Blob | null>;
  /**
   * Makes a font of `dna.font` usable on canvas and returns its CSS family list. Resolves with the
   * fallback when the font cannot be loaded; `missing` then names it.
   */
  font(
    key: string,
    face: { weight: number; italic: boolean; text: string },
  ): Promise<{ family: string; missing?: string }>;
  /**
   * The files behind a font of `dna.font`, for solid letters. Empty when only the operating system
   * has it: such text is then named in `missing`, never drawn in another font unnoticed.
   */
  fontFiles?(
    key: string,
    face: { weight: number; italic: boolean; text: string },
  ): Promise<FontFile[]>;
  /** Bytes of a 3D model or a picture of light, or null when it is not on this device. */
  file?(assetId: string): Promise<Blob | null>;
  /** A mesh that is being edited and is not stored yet, by the hash its asset names. */
  mesh?(sha256: string): Mesh | undefined;
}

/** One font file, with what it covers when a family is split over several. */
export interface FontFile {
  /** Same id, same bytes: outlines are kept by it. */
  id: string;
  bytes: Uint8Array;
  /** A weight, or the range of a variable font. */
  weight?: readonly [number, number];
  italic?: boolean;
  /** As in CSS, for families split by script. */
  unicodeRange?: string;
}

export interface RendererLimits {
  /** Longest side of a picture this graphics chip can draw. */
  maxSize: number;
  /** Half-float buffers: highlights above white survive until the end. */
  highRange: boolean;
  /** Name of the graphics chip where the browser tells it. */
  device: string;
}

export interface RenderOptions {
  /** Output pixels per composition pixel. */
  scale: number;
  /** Most motion blur samples; 0 switches it off. Default: what the composition asks for. */
  samples?: number;
  /**
   * Renders averaged into each frame of a 3D scene: soft shadows, lens blur, motion blur and smooth
   * edges come from them. Default: `SCENE_SAMPLES.preview`; an export takes its quality's number.
   */
  sceneSamples?: number;
  /**
   * Milliseconds a frame may spend on working out smoke that lies far ahead. When they are over the
   * picture shows the moment reached so far and `Renderer.behind` is true. Default: no limit.
   */
  patience?: number;
  /** Keep transparency instead of the composition's background. */
  transparent?: boolean;
  /**
   * Follows light paths in 3D scenes. The picture shows what `CompositionRenderer.refine` has
   * reached; before that, the usual one.
   */
  traced?: TraceOptions;
  /** A measured floor and outlines over one scene layer, for whoever works on it. */
  guides?: LayerGuides;
}
export interface LayerGuides extends SceneGuides {
  layerId: string;
}

export interface Renderer {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly limits: RendererLimits;
  /** Cheap when little changed: unchanged layers keep their drawn sources. */
  setDocument(doc: RuneDocument): void;
  /** Loads the pictures, drawings, fonts and footage a composition and those inside it use. */
  prepare(compositionId: string): Promise<{ missing: string[] }>;
  /** Resolves when the footage of one moment has been decoded; `render` then shows exactly it. */
  ready(compositionId: string, time: number): Promise<void>;
  /**
   * Draws one moment, synchronously. Sources that are not loaded yet are left out; footage shows
   * the nearest frame decoded so far while the right one is fetched.
   */
  render(compositionId: string, time: number, options: RenderOptions): void;
  /** The last picture shows smoke at an earlier moment than asked for: draw again. */
  readonly behind: boolean;
  /** Stand-ins came or went: the next `prepare` opens the footage again. */
  reopenFootage(): void;
  /** The object of a scene a ray meets first. Text, drawings and models must be prepared. */
  pick(scene: SceneFrame, ray: SceneRay): string | null;
  /** The same, with the place where the ray meets it. */
  meet(scene: SceneFrame, ray: SceneRay): { id: string; point: Vec3 } | null;
  /** The box around one copy of an object, in the object's own space. */
  boxOf(scene: SceneFrame, objectId: string): SceneBox | null;
  /** An object as a mesh to edit, with its materials, before its modifiers or after them. */
  meshOf(scene: SceneFrame, objectId: string, after: boolean): Body | null;
  /** Why modifiers of an object did nothing or less, by their place among those that are on. */
  modifierProblems(scene: SceneFrame, objectId: string): ReadonlyMap<number, string>;
  /** The graphics chip dropped its memory; the renderer restores itself, then calls this. */
  onRestored: (() => void) | null;
  /** A footage frame asked for by `render` has arrived: draw again when not playing. */
  onFootage: (() => void) | null;
  dispose(): void;
}

export type VideoFormat = "mp4-h264" | "mp4-hevc" | "mp4-av1" | "webm-vp9" | "webm-av1";
export type ExportQuality = "standard" | "high" | "master";

export interface ExportRequest {
  doc: RuneDocument;
  compositionId: string;
  assets: RenderAssets;
  /** Output pixels per composition pixel, for example 2 for 4K from a 1080p composition. */
  scale: number;
  /** Seconds. Default: the whole composition. */
  range?: { start: number; end: number };
  /** Frames a second. Default: the composition's own. */
  fps?: number;
  signal?: AbortSignal;
  onProgress?(done: number, total: number): void;
  /** Waited for between frames: a host lets the person who goes on working go first. */
  pause?(): Promise<void> | void;
}

/** `preview` while playing, `still` once the picture rests. */
export const SCENE_SAMPLES = {
  preview: 4,
  still: 48,
  standard: 32,
  high: 96,
  master: 256,
} as const satisfies Record<ExportQuality | "preview" | "still", number>;

/** Light paths per pixel of a ray-traced picture. */
export const TRACE_SAMPLES = {
  standard: 64,
  high: 256,
  master: 1024,
} as const satisfies Record<ExportQuality, number>;

/** Why an export stopped, in words a person can act on. */
export class ExportError extends Error {
  readonly code: "too-large" | "unsupported" | "missing" | "failed";
  constructor(code: ExportError["code"], message: string) {
    super(message);
    this.name = "ExportError";
    this.code = code;
  }
}
