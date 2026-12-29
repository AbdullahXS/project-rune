/** What the screen and the two workers that read files say to each other. */
import type { Changes, ImportedPage, PdfAs, PdfPage } from "@rune/import";

/** A picture out of a file, packed and ready to be stored. */
export interface PackedPicture {
  key: string;
  file: Blob;
  wide: boolean;
  /** What it was put together from, for the photo editor. */
  layers?: Blob;
}
/** A file that was read. Pictures come as files, everything else as it is. */
export interface ReadFile {
  format: "svg" | "psd" | "pdf" | "picture";
  name: string;
  pages: ImportedPage[];
  pictures: PackedPicture[];
  changes: Changes;
}

export type DesignJob = { kind: "svg" | "psd"; file: Blob; name: string };
export type PdfJob =
  | { kind: "open"; file: Blob; name: string; password?: string | undefined }
  | { kind: "preview"; page: number; side: number }
  | { kind: "read"; pages: number[]; as: PdfAs };
export interface PdfOpened {
  pages: PdfPage[];
  count: number;
}

export type Answer =
  | { id: number; ok: true; value: unknown }
  | {
      id: number;
      ok: false;
      /** In words for the person; absent for a fault of the program. */
      message?: string;
      password?: "needed" | "wrong";
    }
  /** Still at work; `done` counts pages. */
  | { id: number; done: number };
