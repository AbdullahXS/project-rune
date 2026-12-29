/** For tests that make a design, export it, and read the file with a program that did not write it. */
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { unzlibSync } from "fflate";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..").replaceAll("\\", "/");

export interface Made {
  pdf: string;
  pngs: string[];
  warnings: string[];
  /** Another file that the design's own script made. */
  extra?: string | undefined;
}

/**
 * Builds a design in the page and exports it as PDF and, page by page, as PNG. With settings of its
 * own only that one file is made, and PNGs of the first `screens` pages; `pdf` holds the file
 * whatever it is.
 */
export async function exported(
  page: Page,
  build: string,
  wanted: object = {},
  screens = "format" in wanted ? 0 : Number.POSITIVE_INFINITY,
): Promise<Made> {
  // Not the start page: its clean-up of unused files could take the pictures stored below.
  await page.goto("/#/none");
  return page.evaluate(
    async ([root, build, wanted, screens]) => {
      const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
      const document = await load("packages/document/src/index.ts");
      const { getPlatform } = await load("apps/studio/src/platform/index.ts");
      const formats = await load("apps/studio/src/editor/export/formats.ts");
      const store = async (canvas: OffscreenCanvas, name: string, type = "image/png") => {
        const file = await canvas.convertToBlob({ type, quality: 0.95 });
        const bytes = new Uint8Array(await file.arrayBuffer());
        const blob = await getPlatform().blobs.put(bytes, type);
        return {
          id: document.createId("a"),
          kind: "image",
          name,
          origin: "upload",
          storage: {
            key: `local/${blob.sha256}`,
            sha256: blob.sha256,
            mime: type,
            bytes: blob.size,
            width: canvas.width,
            height: canvas.height,
          },
        };
      };
      /** Stores a file as it is. */
      const keep = async (bytes: Uint8Array, type: string) =>
        (await getPlatform().blobs.put(bytes, type)) as { sha256: string; size: number };
      const font = async (path: string, family: string) => {
        const file = await fetch(`/@fs/${root}/${path}`);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const blob = await getPlatform().blobs.put(bytes, "font/woff2");
        return {
          id: document.createId("a"),
          kind: "font",
          name: family,
          storage: {
            key: `local/${blob.sha256}`,
            sha256: blob.sha256,
            mime: "font/woff2",
            bytes: blob.size,
          },
        };
      };
      const make = new Function("tools", `return (async () => { ${build} })()`);
      const tools = {
        ...document,
        load,
        store,
        font,
        keep,
        extra: undefined as BlobPart | undefined,
      };
      const doc = await make(tools);
      const pageIds = document.outputPages(doc);
      const settings = {
        format: "pdf",
        pageIds,
        scales: [1],
        viewportWidth: 1280,
        pattern: "{n}",
        selectionOnly: false,
        ...wanted,
      };
      const base64 = async (blob: Blob) => {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let out = "";
        for (let i = 0; i < bytes.length; i += 0x8000)
          out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(out);
      };
      const extra = tools.extra && (await base64(new Blob([tools.extra])));
      const pdf = await formats.buildExport(doc, settings, { selection: [] });
      const pngs: string[] = [];
      for (const id of pageIds.slice(0, screens)) {
        const png = await formats.buildExport(
          doc,
          { ...settings, format: "png", pageIds: [id] },
          { selection: [] },
        );
        pngs.push(await base64(png.blob));
      }
      return { pdf: await base64(pdf.blob), pngs, warnings: pdf.warnings, extra };
    },
    [root, build, wanted, Math.min(screens, 1000)] as const,
  );
}

/** One page of a PDF as pdf.js draws it, `width` pixels wide, as a PNG. */
export async function drawnPage(page: Page, pdf: string, number: number, width: number) {
  const png = await page.evaluate(
    async ([root, pdf, number, width]) => {
      const base = `/@fs/${root}/apps/studio/node_modules/pdfjs-dist/build`;
      const js = await import(/* @vite-ignore */ `${base}/pdf.mjs`);
      js.GlobalWorkerOptions.workerSrc = `${base}/pdf.worker.mjs`;
      const data = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
      const sheet = await (await js.getDocument({ data }).promise).getPage(number);
      const viewport = sheet.getViewport({ scale: width / sheet.getViewport({ scale: 1 }).width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await sheet.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
      return canvas.toDataURL("image/png").split(",")[1]!;
    },
    [root, pdf, number, width] as const,
  );
  return Buffer.from(png, "base64");
}

/**
 * The fonts inside a PDF that Rune wrote: their names, and how many of their letters draw anything.
 * Reads the letters from the font files themselves (CFF), not from what the PDF says about them.
 */
export function fontsIn(pdf: Buffer): { name: string; drawn: number }[] {
  const raw = pdf.toString("latin1");
  /** The entries of a CFF list from `at`, and where it ends. */
  const list = (font: Buffer, at: number) => {
    const count = font.readUInt16BE(at);
    if (!count) return { items: [] as Buffer[], end: at + 2 };
    const size = font[at + 2]!;
    const offset = (i: number) => font.readUIntBE(at + 3 + i * size, size);
    const from = at + 2 + (count + 1) * size;
    return {
      items: Array.from({ length: count }, (_, i) =>
        font.subarray(from + offset(i), from + offset(i + 1)),
      ),
      end: from + offset(count),
    };
  };
  return [...raw.matchAll(/\/FontName \/\w+\+(\S+) [^>]*?\/FontFile3? (\d+) 0 R/g)].map(
    ([, name, id]) => {
      const head = new RegExp(`(?:^|\\n)${id} 0 obj\\n<<[^>]*/Length (\\d+)[^>]*>>\\nstream\\n`);
      const found = head.exec(raw)!;
      const from = found.index + found[0].length;
      const packed = pdf.subarray(from, from + Number(found[1]));
      const font = packed[0] === 0x78 ? Buffer.from(unzlibSync(packed)) : packed;
      const names = list(font, font[2]!);
      const [top] = list(font, names.end).items;
      let letters = 0;
      for (let i = 0, value = 0; i < top!.length; ) {
        const b = top![i]!;
        if (b === 29) {
          value = top!.readInt32BE(i + 1);
          i += 5;
        } else if (b === 28) {
          value = top!.readInt16BE(i + 1);
          i += 3;
        } else if (b === 30) {
          while ((top![++i]! & 15) !== 15);
          i++;
        } else {
          // 17 says where the drawings of the letters are; 12 begins a command of two bytes.
          if (b === 17) letters = value;
          i += b === 12 ? 2 : 1;
        }
      }
      // A letter that draws nothing is its width and an end, four bytes in all.
      const drawn = list(font, letters).items.filter((l) => l.length > 4).length;
      return { name: name!, drawn };
    },
  );
}

/** One page of a PDF drawn by pdf.js, beside the PNG of the same page, and how far they are apart. */
export async function compare(page: Page, made: Made, number: number, name: string) {
  const out = await page.evaluate(
    async ([root, pdf, png, number]) => {
      const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
      const base = "apps/studio/node_modules/pdfjs-dist/build";
      const js = await load(`${base}/pdf.mjs`);
      js.GlobalWorkerOptions.workerSrc = `/@fs/${root}/${base}/pdf.worker.mjs`;
      const bytes = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
      const file = await js.getDocument({ data: bytes }).promise;
      const sheet = await file.getPage(number);
      const image = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${png}`)).blob(),
      );
      const viewport = sheet.getViewport({
        scale: image.width / sheet.getViewport({ scale: 1 }).width,
      });
      const canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext("2d")!;
      await sheet.render({ canvasContext: ctx, viewport, canvas: null }).promise;
      const other = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      other.drawImage(image, 0, 0);
      const [p, q] = [ctx, other].map((c) => c.getImageData(0, 0, image.width, image.height).data);
      const map = new ImageData(image.width, image.height);
      let off = 0;
      /** The average colour of 3 by 3 pixels: soft edges of letters differ between two programs. */
      const mean = (data: Uint8ClampedArray, x: number, y: number, k: number) => {
        let sum = 0;
        for (let v = -1; v <= 1; v++)
          for (let u = -1; u <= 1; u++) sum += data[((y + v) * image.width + x + u) * 4 + k]!;
        return sum / 9;
      };
      // A browser may put letters on whole pixels, and a PDF has them between, so the same thing
      // one pixel further on is the same thing. What is missing or elsewhere is found as before.
      const apart = (x: number, y: number, dx: number, dy: number) =>
        Math.max(
          ...[0, 1, 2].map((k) => Math.abs(mean(q!, x, y, k) - mean(p!, x + dx, y + dy, k))),
        );
      const near = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const;
      for (let y = 2; y < image.height - 2; y++) {
        for (let x = 2; x < image.width - 2; x++) {
          let far = apart(x, y, 0, 0);
          if (far > 48) far = Math.min(far, ...near.map(([dx, dy]) => apart(x, y, dx, dy)));
          if (far > 48) off++;
          const i = (y * image.width + x) * 4;
          map.data.set([far > 48 ? 255 : 255 - far, 255 - far, 255 - far, 255], i);
        }
      }
      const both = new OffscreenCanvas(image.width * 3, image.height);
      const g = both.getContext("2d")!;
      g.drawImage(image, 0, 0);
      g.drawImage(canvas, image.width, 0);
      g.putImageData(map, image.width * 2, 0);
      const shot = new Uint8Array(await (await both.convertToBlob()).arrayBuffer());
      let text = "";
      for (let i = 0; i < shot.length; i += 0x8000)
        text += String.fromCharCode(...shot.subarray(i, i + 0x8000));
      return { off: off / (image.width * image.height), shot: btoa(text) };
    },
    [root, made.pdf, made.pngs[number - 1]!, number] as const,
  );
  await mkdir("test-results/pdf", { recursive: true });
  await writeFile(`test-results/pdf/${name}-${number}.png`, Buffer.from(out.shot, "base64"));
  await writeFile(`test-results/pdf/${name}.pdf`, Buffer.from(made.pdf, "base64"));
  console.log(name, number, "off", out.off.toFixed(5), JSON.stringify(made.warnings));
  return out.off;
}

export async function words(made: Made, number = 1) {
  const file = await getDocument({
    data: new Uint8Array(Buffer.from(made.pdf, "base64")),
    useSystemFonts: false,
  }).promise;
  const content = await (await file.getPage(number)).getTextContent();
  return content.items
    .map((i) => ("str" in i ? i.str : ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

export async function addresses(made: Made, number = 1) {
  const file = await getDocument({ data: new Uint8Array(Buffer.from(made.pdf, "base64")) }).promise;
  const marks = await (await file.getPage(number)).getAnnotations();
  return marks.flatMap((m) => m.url ?? []);
}

export interface Part {
  role: string;
  text: string;
  alt?: string;
}

/** What a reader for the blind finds in the first page, and the bookmarks beside it. */
export async function meaning(made: Made) {
  const file = await getDocument({ data: new Uint8Array(Buffer.from(made.pdf, "base64")) }).promise;
  const page = await file.getPage(1);
  const { items } = await page.getTextContent({ includeMarkedContent: true });
  const texts = new Map<string, string>();
  const open: (string | null)[] = [];
  let outside = "";
  for (const item of items) {
    if ("str" in item) {
      const id = open.findLast((o) => o !== null);
      if (id) texts.set(id, `${texts.get(id) ?? ""}${item.str}${item.hasEOL ? " " : ""}`);
      else outside += item.str;
    } else if (item.type === "endMarkedContent") open.pop();
    else open.push(item.type === "beginMarkedContentProps" ? (item.id ?? null) : null);
  }
  const parts: Part[] = [];
  type Node = { role?: string; alt?: string; type?: string; id?: string; children?: Node[] };
  const visit = (node: Node) => {
    if (node.role && node.role !== "Root") {
      const own = (node.children ?? []).filter((c) => c.type === "content");
      const text = own.map((c) => texts.get(c.id ?? "") ?? "").join(" ");
      parts.push({
        role: node.role,
        text: text.replace(/\s+/g, " ").trim(),
        ...(node.alt && { alt: node.alt }),
      });
    }
    for (const child of node.children ?? []) visit(child);
  };
  const tree = (await page.getStructTree()) as Node | null;
  if (tree) visit(tree);
  type Mark = { title: string; items: Mark[] };
  const names = (marks: Mark[]): unknown[] =>
    marks.map((m) => (m.items.length ? [m.title, names(m.items)] : m.title));
  const { info } = (await file.getMetadata()) as { info: { Title?: string; Language?: string } };
  return {
    parts,
    outside: outside.trim(),
    bookmarks: names(((await file.getOutline()) ?? []) as Mark[]),
    tagged: (await file.getMarkInfo())?.Marked === true,
    lang: info.Language,
    title: info.Title,
  };
}

/** Browsers do not open TIFF. */
export function tiffAsPng(file: Buffer): Buffer {
  const require = createRequire(new URL("../../../packages/print/package.json", import.meta.url));
  const { decode, decodeImage, toRGBA8 } = require("utif2");
  const { PNG } = require("pngjs");
  const [ifd] = decode(file);
  decodeImage(file, ifd);
  const png = new PNG({ width: ifd.width, height: ifd.height });
  png.data = Buffer.from(toRGBA8(ifd));
  return PNG.sync.write(png);
}

export const isPicture = (b: Buffer) =>
  b.length > 12 &&
  (b.readUInt32BE(0) === 0x89504e47 ||
    b.readUInt16BE(0) === 0xffd8 ||
    b.subarray(0, 2).toString("latin1") === "BM" ||
    b.subarray(0, 4).toString("latin1") === "RIFF" ||
    b.subarray(4, 8).toString("latin1") === "ftyp");

/**
 * How many pixels of the hidden and of the shown half of the first photo in CROPPED each picture
 * has, and of the light half of the second one, which belongs at the top.
 */
export function halves(page: Page, pictures: readonly Buffer[]) {
  return page.evaluate(
    async (files) => {
      const out: { hidden: number; shown: number; open: number; upright: boolean }[] = [];
      for (const file of files) {
        const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes])).catch(() => null);
        if (!image) continue;
        const g = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        g.drawImage(image, 0, 0);
        const { data } = g.getImageData(0, 0, image.width, image.height);
        const count = { hidden: 0, shown: 0, open: 0, upright: false };
        let top = 0;
        for (let i = 0; i < data.length; i += 4) {
          const [r, green, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
          if (r > 180 && green < 90 && b > 180) count.hidden++;
          if (r < 70 && green > 120 && b > 100 && b < 180) count.shown++;
          if (r > 200 && green > 85 && green < 135 && b < 110) {
            count.open++;
            if (i < data.length / 2) top++;
          }
        }
        count.upright = top > count.open * 0.9;
        out.push(count);
      }
      return out;
    },
    pictures.map((b) => b.toString("base64")),
  );
}
