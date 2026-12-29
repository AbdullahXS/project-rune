/**
 * Reads one PDF. pdf.js runs in here with both of its halves, so that stopping this worker stops
 * everything. All it may need, character maps, fonts and a decoder, comes with the app; the names
 * it asks for are looked up in the lists below, so it cannot ask for anything else.
 */
import { openPdf, type PdfFile } from "@rune/import/pdf";
import * as lib from "pdfjs-dist";
// It finds its other half under this name instead of loading a script.
import * as half from "pdfjs-dist/build/pdf.worker.mjs";
import decoder from "pdfjs-dist/wasm/openjpeg_nowasm_fallback.js?url&no-inline";
import { failed, ready } from "./answer.ts";
import type { Answer, PdfJob, PdfOpened } from "./protocol.ts";

(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = half;

// The licences of these files go wherever the files go.
const MAPS = import.meta.glob<string>("../../node_modules/pdfjs-dist/cmaps/{*.bcmap,LICENSE}", {
  query: "?url&no-inline",
  import: "default",
  eager: true,
});
const FONTS = import.meta.glob<string>(
  "../../node_modules/pdfjs-dist/standard_fonts/{*.pfb,*.ttf,LICENSE*}",
  {
    query: "?url&no-inline",
    import: "default",
    eager: true,
  },
);

async function data(kind: "cmaps" | "fonts", name: string): Promise<Uint8Array> {
  const list = kind === "cmaps" ? MAPS : FONTS;
  const folder = kind === "cmaps" ? "cmaps" : "standard_fonts";
  const url = list[`../../node_modules/pdfjs-dist/${folder}/${name}`];
  if (!url) throw new Error("The app has no such file");
  const answer = await fetch(url);
  if (!answer.ok) throw new Error("A file of the app is missing");
  return new Uint8Array(await answer.arrayBuffer());
}

const paper = {
  create(width: number, height: number) {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2d context");
    return { canvas, context };
  },
  async bytes(from: unknown) {
    const canvas = from as OffscreenCanvas;
    const file = await canvas.convertToBlob({ type: "image/png" });
    canvas.width = canvas.height = 0;
    return new Uint8Array(await file.arrayBuffer());
  },
};

let pdf: PdfFile | null = null;
const tell = (answer: Answer) => self.postMessage(answer);

async function work(id: number, job: PdfJob): Promise<unknown> {
  if (job.kind === "open") {
    await pdf?.close();
    pdf = await openPdf(new Uint8Array(await job.file.arrayBuffer()), {
      lib,
      data,
      paper,
      name: job.name,
      password: job.password,
      // pdf.js wants a folder and puts a name behind it; behind the # nobody looks at either.
      decoders: `${new URL(decoder, self.location.href).href}#/`,
    });
    return { pages: pdf.pages, count: pdf.count } satisfies PdfOpened;
  }
  if (!pdf) throw new Error("No PDF is open");
  if (job.kind === "preview") {
    const bytes = await pdf.preview(job.page, job.side);
    return bytes && new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/png" });
  }
  return ready(
    await pdf.read({
      pages: job.pages,
      as: job.as,
      onPage: (done) => tell({ id, done }),
    }),
  );
}

// One at a time: previews and reading share the pages of the file.
let last: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data: message }: MessageEvent<{ id: number; job: PdfJob }>) => {
  const { id, job } = message;
  last = last
    .then(() => work(id, job))
    .then(
      (value) => tell({ id, ok: true, value }),
      (error) => {
        const answer = failed(id, error);
        if ("ok" in answer && !answer.ok && !answer.message) console.error(error);
        tell(answer);
      },
    );
};
