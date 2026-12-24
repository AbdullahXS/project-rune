/** What a page of a PDF holds, in page pixels with y going down. */
import type { Raster } from "../bytes.ts";

export type Matrix = [number, number, number, number, number, number];

export type PathOp =
  | ["M", number, number]
  | ["L", number, number]
  | ["C", number, number, number, number, number, number]
  | ["Z"];

export interface Rgba {
  /** 0 to 1. */
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface Stop {
  at: number;
  colour: Rgba;
}

export type Paint =
  | { type: "solid"; colour: Rgba }
  | { type: "linear"; from: [number, number]; to: [number, number]; stops: Stop[]; matrix?: Matrix }
  | {
      type: "radial";
      centre: [number, number];
      focus: [number, number];
      radius: number;
      stops: Stop[];
      matrix?: Matrix;
    };

export interface Stroke {
  colour: Rgba;
  width: number;
  cap?: 0 | 1 | 2;
  join?: 0 | 1 | 2;
  miter?: number;
  dash?: number[];
  dashOffset?: number;
}

export interface PdfImage {
  raster: Raster;
  /** The same picture as a JPEG, used unchanged when colours stay RGB. */
  jpeg?: Uint8Array | undefined;
}

export interface Glyph {
  id: number;
  x: number;
  y: number;
}

export type Item =
  | { type: "path"; path: PathOp[]; fill?: Paint; stroke?: Stroke; evenOdd?: boolean }
  | { type: "text"; font: string; size: number; colour: Rgba; glyphs: Glyph[]; skew?: number }
  | { type: "image"; image: PdfImage; x: number; y: number; width: number; height: number }
  | {
      type: "group";
      matrix?: Matrix;
      opacity?: number;
      blend?: string;
      clip?: { path: PathOp[]; evenOdd?: boolean };
      items: Item[];
    };

export interface Link {
  x: number;
  y: number;
  width: number;
  height: number;
  /** A web address, or the index of another page. */
  to: string | number;
}

export interface ScenePage {
  width: number;
  height: number;
  items: Item[];
  links?: Link[];
}

export interface GlyphShape {
  /** Advance in font units. */
  advance: number;
  /** In font units, y going up. */
  path: PathOp[];
  /** The text it stands for, for search and copy. */
  unicode: string;
}

/** A font as far as the pages use it. Only these glyphs are written into the file. */
export interface FontProgram {
  name: string;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  glyphs: Map<number, GlyphShape>;
}

export const rect = (x: number, y: number, w: number, h: number): PathOp[] => [
  ["M", x, y],
  ["L", x + w, y],
  ["L", x + w, y + h],
  ["L", x, y + h],
  ["Z"],
];
