import type { Licence } from "./licence.ts";
import type { SourceId } from "./sources.ts";

/** What a result is once it is in the project. */
export type ResultKind =
  "picture" | "drawing" | "icon" | "font" | "light" | "model" | "film" | "sound";

export interface Result {
  source: SourceId;
  id: string;
  kind: ResultKind;
  name: string;
  author?: string;
  licence: Licence;
  /** The page a person can visit to check the licence. */
  page: string;
  /** Small picture or SVG. Fonts have none: their preview is their own file. */
  preview?: string;
  /** The file itself, where the search already names it. */
  file?: string;
  /** Seconds, of film and sound. */
  seconds?: number;
  /** Size of the whole picture, where the source says it. */
  size?: { width: number; height: number };
  /** A single-colour icon, drawn in the colour of the text. */
  mono?: boolean;
  /** A warning the licence does not cover, such as people or trade marks. */
  caution?: string;
}
