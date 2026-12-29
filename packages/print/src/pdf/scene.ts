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
  /** The name of an ink of its own that prints it. The numbers are what a screen shows. */
  spot?: string | undefined;
}

/** What the printer does with an ink of its own. */
export interface Spot {
  /** What stands in for it where it is only shown or proofed, 0 to 1. */
  cmyk?: readonly [number, number, number, number] | undefined;
  /** Lies on top of what is below instead of leaving a hole in it, as cutting lines must. */
  overprint?: boolean | undefined;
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
  /** A gradient instead of the colour. It has to be opaque. */
  paint?: Exclude<Paint, { type: "solid" }>;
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
  /** It came from a photo, so it is written as a JPEG again rather than several times as large. */
  photo?: boolean | undefined;
}

export interface Glyph {
  id: number;
  x: number;
  y: number;
}

export type Item =
  | { type: "path"; path: PathOp[]; fill?: Paint; stroke?: Stroke; evenOdd?: boolean }
  | {
      type: "text";
      font: string;
      size: number;
      colour: Rgba;
      glyphs: Glyph[];
      skew?: number;
      /** Fills the letters instead of `colour`. */
      paint?: Exclude<Paint, { type: "solid" }>;
      /** Drawn along their outlines, over the fill. */
      stroke?: Stroke;
    }
  /** Unseen words over a part that is a picture, so that it can still be searched and copied. */
  | { type: "words"; words: Word[] }
  | { type: "image"; image: PdfImage; x: number; y: number; width: number; height: number }
  | {
      type: "group";
      matrix?: Matrix;
      opacity?: number;
      blend?: string;
      /** What is inside mixes with itself only, not with what is below. */
      isolate?: boolean;
      /** The part of the structure it belongs to. Beginning with `#`, a part of the one around it. */
      tag?: string;
      clip?: { path: PathOp[]; evenOdd?: boolean };
      items: Item[];
    };

/** A word where it is seen. `y` is its top. */
export interface Word {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Link {
  x: number;
  y: number;
  width: number;
  height: number;
  /** A web address, or the index of another page. */
  to: string | number;
  /** The part of the structure it belongs to, and its words. */
  tag?: string | undefined;
  label?: string | undefined;
}

/** What a page means, for those who hear it: headings, lists, tables and pictures in order. */
export interface Tag {
  /** A standard type, such as H1, P, L, LI, LBody, Table, TR, TH, TD, Figure or Sect. */
  role: string;
  /** What is drawn for it says this name. */
  id?: string | undefined;
  /** What a picture shows. */
  alt?: string | undefined;
  /** The language, where it is another one than around it. */
  lang?: string | undefined;
  /** The words of a heading, for the bookmarks, and where it stands. */
  title?: string | undefined;
  x?: number | undefined;
  y?: number | undefined;
  /** A numbered list. */
  numbered?: boolean | undefined;
  /** Whether a heading of a table stands over a column or beside a row. */
  scope?: "Column" | "Row" | undefined;
  children: Tag[];
}

export interface ScenePage {
  width: number;
  height: number;
  items: Item[];
  links?: Link[];
  /** Its parts in the order they are read. Without them the file has no structure. */
  tags?: Tag[] | undefined;
  /** For the bookmarks. */
  name?: string | undefined;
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
