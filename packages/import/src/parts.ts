/**
 * What every reader makes of a file: pages with elements on them, in page pixels, from the bottom
 * up. It knows nothing of the document yet, so that the readers can run in a worker and be tested
 * without a browser.
 */
import type { VectorAsset } from "@rune/document";
import type { Picture } from "@rune/raster";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Look {
  /** Before turning and mirroring, which are done around the middle. */
  box: Box;
  name?: string | undefined;
  opacity?: number | undefined;
  /** A CSS blend mode. */
  blend?: string | undefined;
  /** Degrees, clockwise. */
  rotate?: number | undefined;
  flipX?: boolean | undefined;
  flipY?: boolean | undefined;
  hidden?: boolean | undefined;
  /** Not to be picked by accident. */
  locked?: boolean | undefined;
  shadow?: { x: number; y: number; blur: number; color: string } | undefined;
  blur?: number | undefined;
  /** What of the box is shown, in percent of it. */
  clip?: [number, number][] | undefined;
}

export interface TextRunPart {
  start: number;
  end: number;
  weight?: number;
  italic?: boolean;
  underline?: true;
  strike?: true;
  color?: string;
  /** Multiple of the size of the text. */
  scale?: number;
  script?: "super" | "sub";
  href?: string;
}

export interface TextPart extends Look {
  kind: "text";
  text: string;
  runs: TextRunPart[];
  /** The name the file gives, such as `Helvetica-Bold` or `'Open Sans', sans-serif`. */
  family: string;
  /** What the file says about the letters, for when the name says nothing. */
  hint?: { serif?: boolean; mono?: boolean } | undefined;
  size: number;
  weight: number;
  italic: boolean;
  color: string;
  stroke?: { width: number; color: string } | undefined;
  align: "left" | "center" | "right" | "justify";
  /** Multiple of the size. */
  lineHeight: number;
  /** In em. */
  spacing: number;
  /** Base line of the first line, from the top of the page before turning. */
  baseline: number;
  /**
   * How wide each line is in the file, where it says so: another font is spaced to match. Lines are
   * those of `text`.
   */
  widths?: (number | null)[] | undefined;
  /** The text runs on by itself inside the box instead of keeping the lines of the file. */
  flows?: boolean | undefined;
  /** Where the lines of a text that flows began in the file. */
  breaks?: number[] | undefined;
  caps?: "uppercase" | undefined;
}

export interface VectorPart extends Look {
  kind: "vector";
  /** Its view box is what fills `box`. */
  asset: VectorAsset;
}

export interface PicturePart extends Look {
  kind: "picture";
  /** Key in `Pictures`. */
  picture: string;
  crop?: Box | undefined;
}

export interface GroupPart extends Look {
  kind: "group";
  /** Cut off what reaches over the box. */
  cut?: boolean | undefined;
  children: Part[];
}

export type Part = TextPart | VectorPart | PicturePart | GroupPart;

export interface ImportedPage {
  name: string;
  width: number;
  height: number;
  /** Null: nothing is painted behind the elements. */
  background: string | null;
  parts: Part[];
}

/** Pixels or a file. `layers` keeps what a picture was put together from. */
export type ImportedPicture =
  | { kind: "file"; bytes: Uint8Array }
  | {
      kind: "pixels";
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
      /** Display P3 instead of sRGB. */
      wide?: boolean;
      /** The layers behind it for the photo editor, and the untouched picture below them. */
      layers?: { picture: Picture; active: string };
    };

export type Pictures = Map<string, ImportedPicture>;

export interface Changes {
  kept: string[];
  changed: string[];
  dropped: string[];
}

export interface ImportedFile {
  format: "svg" | "psd" | "pdf";
  name: string;
  pages: ImportedPage[];
  pictures: Pictures;
  changes: Changes;
}

/** A reason to tell the person, in plain words. Anything else that is thrown is a fault. */
export class CannotOpen extends Error {
  override name = "CannotOpen";
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Collects what happened, once each, with the names it concerns. */
export class Report {
  #notes = new Map<string, { dropped: boolean; names: Set<string> }>();

  changed(what: string, name = ""): void {
    this.#add(what, name, false);
  }
  dropped(what: string, name = ""): void {
    this.#add(what, name, true);
  }
  #add(what: string, name: string, dropped: boolean): void {
    const note = this.#notes.get(what) ?? { dropped, names: new Set<string>() };
    if (name) note.names.add(name.slice(0, 60));
    this.#notes.set(what, note);
  }

  changes(pages: readonly ImportedPage[], more: readonly string[] = []): Changes {
    const all = pages.flatMap((p) => every(p.parts));
    const of = (kind: Part["kind"]) => all.filter((p) => p.kind === kind).length;
    const tally = (n: number, one: string, many?: string) => (n ? [plural(n, one, many)] : []);
    const line = ([what, { names }]: [string, { names: Set<string> }]) => {
      const list = [...names];
      const rest = list.length > 4 ? ` and ${list.length - 4} more` : "";
      return names.size ? `${what}: ${list.slice(0, 4).join(", ")}${rest}` : what;
    };
    const notes = [...this.#notes];
    return {
      kept: [
        ...tally(pages.length > 1 ? pages.length : 0, "page"),
        ...tally(of("text"), "text that can be edited", "texts that can be edited"),
        ...tally(of("vector"), "drawing"),
        ...tally(of("picture"), "picture"),
        ...tally(of("group"), "group"),
        ...more,
      ],
      changed: notes.filter(([, n]) => !n.dropped).map(line),
      dropped: notes.filter(([, n]) => n.dropped).map(line),
    };
  }
}

export function every(parts: readonly Part[]): Part[] {
  return parts.flatMap((p) => (p.kind === "group" ? [p, ...every(p.children)] : [p]));
}

export const shifted = <P extends Part>(part: P, dx: number, dy: number): P => {
  const box = { ...part.box, x: part.box.x + dx, y: part.box.y + dy };
  if (part.kind === "group") {
    return { ...part, box, children: part.children.map((c) => shifted(c, dx, dy)) };
  }
  if (part.kind === "text") return { ...part, box, baseline: part.baseline + dy };
  return { ...part, box };
};

/** The room a part takes on the page, turned as it is. */
export function room({ box, rotate = 0 }: Look): Box {
  const a = (rotate * Math.PI) / 180;
  const w = Math.abs(box.width * Math.cos(a)) + Math.abs(box.height * Math.sin(a));
  const h = Math.abs(box.width * Math.sin(a)) + Math.abs(box.height * Math.cos(a));
  return {
    x: box.x + (box.width - w) / 2,
    y: box.y + (box.height - h) / 2,
    width: w,
    height: h,
  };
}
export function around(boxes: readonly Box[]): Box {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}
