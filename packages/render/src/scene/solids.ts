import type { RuneDocument, Scene } from "@rune/document";
import type { FrameShape3D, Matrix4, Rgba } from "@rune/motion";
import type { BufferGeometry, Material, Texture } from "three";
import type { RenderAssets } from "../types.ts";
import type { Body } from "./solids/meshes.ts";
import type { Wash } from "./solids/wash.ts";

/**
 * The seam between what an object is made of (geometry) and how a scene is lit (scene renderer).
 * Pieces are made synchronously from what `prepare` loaded, and kept by content: the same frame
 * twice gives the same geometry objects.
 */
export interface SolidPiece {
  /** Owned by the maker's cache; never dispose or change it. Has positions, normals and uvs. */
  geometry: BufferGeometry;
  /**
   * One entry covers everything. With more, each geometry group names its entry by `materialIndex`;
   * a group may be absent.
   */
  surfaces: PieceSurface[];
  /** Object space, before the object's own matrices: letters that move by themselves. */
  matrix: Matrix4;
  /** 0–1, on top of the material's own. */
  opacity: number;
  /** An open surface, seen from behind too. */
  bothSides?: boolean;
}

export type PieceSurface =
  /**
   * A material of the scene. `color` replaces its colour: a logo that keeps the drawing's. `wash`
   * does so from place to place, unless the material has a picture; `color` is then its middle.
   */
  | { type: "scene"; material: string; color?: Rgba; wash?: Wash }
  /** The model's own material, untouched by Rune's settings. */
  | { type: "own"; material: Material; textures: Texture[] };

export interface SolidMaker {
  /** Loads the fonts, drawings and models of the scenes. Returns names of what is missing. */
  prepare(doc: RuneDocument, scenes: Scene[], assets: RenderAssets): Promise<string[]>;
  /** The document the next pieces are made from: drawings and brand colours come from it. */
  setDocument(doc: RuneDocument): void;
  /**
   * Empty when something it needs is not loaded. `copies` tells how often each piece is drawn:
   * thousands of copies are made of fewer triangles.
   */
  pieces(shape: FrameShape3D, copies?: number): SolidPiece[];
  /** A shape as a mesh to work on. Null when something it needs is not loaded. */
  body(shape: FrameShape3D): Body | null;
  /** Why modifiers of a shape did nothing or less, by their place in its list. */
  problems(shape: FrameShape3D): ReadonlyMap<number, string>;
  /** Forgets GPU copies after a lost context. */
  reset(): void;
  /** Frees what the last frames did not use. */
  endFrame(): void;
  dispose(): void;
}
