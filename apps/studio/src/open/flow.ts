/** The way of a file from being dropped to its report, one file after the other. */
import type { Changes, PdfAs } from "@rune/import";
import { createStore } from "zustand/vanilla";
import { reportError } from "../engine/errors.ts";
import { StorageFullError } from "../platform/types.ts";
import { type DesignKind, unpacked } from "./kind.ts";
import type { ReadFile } from "./protocol.ts";
import { Locked, NotOpened, type OpenPdf, PdfReader, readDesign, Stopped } from "./reader.ts";

export interface PdfChoice {
  pages: number[];
  as: PdfAs;
}
export type Step =
  | {
      kind: "working";
      name: string;
      /** 0 to 1, or null while nobody knows. */
      share: number | null;
      stop(): void;
    }
  | {
      kind: "password";
      name: string;
      /** How many were wrong so far. */
      wrong: number;
      /** One is being tried. */
      busy: boolean;
      answer(password: string | null): void;
    }
  | { kind: "pages"; name: string; pdf: OpenPdf; answer(choice: PdfChoice | null): void }
  | { kind: "report"; report: ImportReport; close(): void };

export interface ImportReport {
  title: string;
  /** Why nothing was opened. */
  reason?: string;
  changes?: Changes;
  onShow?: (() => void) | undefined;
}

export const importStep = createStore<{ step: Step | null }>(() => ({ step: null }));
const show = (step: Step | null) => importStep.setState({ step });

/** Resolves when the person has read it. */
export const showReport = (report: ImportReport): Promise<void> =>
  new Promise((done) => {
    show({
      kind: "report",
      report,
      close: () => {
        show(null);
        done();
      },
    });
  });

const baseName = (file: File) => file.name.replace(/\.[^.]+$/, "").trim() || "Untitled";

async function readPdf(file: File): Promise<ReadFile> {
  const name = baseName(file);
  const reader = new PdfReader(file, name);
  const working = (share: number | null) =>
    show({ kind: "working", name: file.name, share, stop: () => reader.stop() });
  try {
    let pdf: OpenPdf | null = null;
    let password: string | undefined;
    let wrong = 0;
    working(null);
    while (!pdf) {
      try {
        pdf = await reader.open(password);
      } catch (error) {
        if (!(error instanceof Locked)) throw error;
        if (error.wrong) wrong++;
        const asked = { kind: "password", name: file.name, wrong } as const;
        const given = await new Promise<string | null>((answer) =>
          show({ ...asked, busy: false, answer }),
        );
        if (given === null) throw new Stopped();
        password = given;
        // The window stays, so that typing goes on in it if this one is wrong too.
        show({ ...asked, busy: true, answer: () => reader.stop() });
      }
    }
    const open = pdf;
    const choice = await new Promise<PdfChoice | null>((answer) =>
      show({ kind: "pages", name: file.name, pdf: open, answer }),
    );
    if (!choice) throw new Stopped();
    working(0);
    return await open.read(choice.pages, choice.as, (done) =>
      working((done / choice.pages.length) * 0.9),
    );
  } finally {
    reader.stop();
  }
}

async function read(file: File, kind: DesignKind): Promise<ReadFile> {
  if (kind === "pdf") return readPdf(file);
  let source: Blob = file;
  if (kind === "svg") {
    try {
      source = await unpacked(file);
    } catch (error) {
      throw new NotOpened(
        error instanceof RangeError
          ? "SVG files can be up to 24 MB."
          : "The file is damaged and cannot be unpacked.",
      );
    }
  }
  const job = readDesign({ kind, file: source, name: baseName(file) });
  show({ kind: "working", name: file.name, share: null, stop: job.stop });
  return job.done;
}

/** What placing made of it, and how to get there. */
export interface Outcome {
  changed: string[];
  dropped: string[];
  onShow?: () => void;
}

/** Reads a file, has it placed by `put`, and ends with the report. Never throws. */
export async function importDesign(
  file: File,
  kind: DesignKind | { reason: string },
  put: (read: ReadFile, onProgress: (share: number) => void) => Promise<Outcome>,
): Promise<boolean> {
  const failed = async (reason: string) => {
    await showReport({ title: `${file.name} was not imported`, reason });
    return false;
  };
  if (typeof kind === "object") return failed(kind.reason);
  try {
    const made = await read(file, kind);
    const { changes } = made;
    const placing = (share: number | null) =>
      show({ kind: "working", name: file.name, share, stop: () => {} });
    placing(0.9);
    const { onShow, changed, dropped } = await put(made, (share) => placing(0.9 + share * 0.1));
    await showReport({
      title: `${file.name} was imported`,
      changes: {
        kept: changes.kept,
        changed: [...changes.changed, ...changed],
        dropped: [...changes.dropped, ...dropped],
      },
      onShow,
    });
    return true;
  } catch (error) {
    if (error instanceof Stopped) {
      show(null);
      return false;
    }
    if (error instanceof NotOpened || error instanceof StorageFullError) {
      return failed(error.message);
    }
    return failed(reportError(error, "import").message);
  }
}
