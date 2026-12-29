/** Words of the photo editor. They are drawn here, where the fonts are, and sent to the worker. */
import type { FontAsset, RuneDocument } from "@rune/document";
import { type Matrix, onMatrix, type TextSpec } from "@rune/raster/settings";
import { cssFamily, fontsHref } from "../editor/dna/fonts-loader.ts";
import { type Family, familyOfAsset, nearestWeight } from "../editor/text/fonts.ts";
import { fontSource } from "../features/fonts.ts";
import { familyFor, installed } from "../open/fonts.ts";
import { getPlatform } from "../platform/index.ts";
import type { Session } from "./session.ts";

/** The font a name stands for here: one of the project, one that is offered, or the nearest. */
export function familyNamed(doc: RuneDocument, name: string): { family: Family; exact: boolean } {
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind !== "font") continue;
    const family = familyOfAsset(asset);
    if (family.family === name) return { family, exact: true };
  }
  return familyFor({ family: name }, installed());
}

const loading = new Map<string, Promise<void>>();
async function loadFont(doc: RuneDocument, family: Family, weight: number): Promise<void> {
  const key = `${family.source}:${family.assetId ?? family.family}:${weight}`;
  let there = loading.get(key);
  if (!there) {
    there = fetchFont(doc, family, weight);
    loading.set(key, there);
    // Without a connection the next change tries again.
    there.catch(() => loading.delete(key));
  }
  await there;
}
async function fetchFont(doc: RuneDocument, family: Family, weight: number): Promise<void> {
  if (family.source === "asset") {
    const asset = doc.assets[family.assetId ?? ""] as FontAsset | undefined;
    const blob = asset && (await getPlatform().blobs.get(asset.storage.sha256));
    if (!blob) throw new Error("This font is not on this device.");
    const face = new FontFace(family.family, new Uint8Array(blob.bytes).buffer as ArrayBuffer);
    document.fonts.add(await face.load());
    return;
  }
  const href =
    family.source === "google" ? fontsHref([{ family: family.family, weights: [weight] }]) : null;
  if (!href) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = fontSource(href);
  await new Promise<void>((done, failed) => {
    link.onload = () => done();
    link.onerror = () => failed(new Error("The font could not be loaded."));
    document.head.append(link);
  });
}

/** Where a line's letters stand in it, as Photoshop has it too: raster/src/psd-text.ts. */
const RISE = 0.8;

export interface Line {
  text: string;
  width: number;
}
/** Breaks at spaces where a line is wider than `width`; a word that is wider by itself stays whole. */
export function linesOf(
  text: string,
  width: number | null,
  measure: (text: string) => number,
): Line[] {
  const out: Line[] = [];
  for (const line of text.split("\n")) {
    if (width === null) {
      out.push({ text: line, width: measure(line) });
      continue;
    }
    let now = "";
    for (const word of line.split(/(?<=\s)/)) {
      if (now && measure((now + word).trimEnd()) > width) {
        out.push({ text: now.trimEnd(), width: measure(now.trimEnd()) });
        now = word;
      } else now += word;
    }
    out.push({ text: now, width: measure(now) });
  }
  return out;
}

const LARGEST = 60_000_000;
export async function drawText(
  session: Session,
  doc: RuneDocument,
  spec: TextSpec,
  matrix: Matrix,
) {
  const { family } = familyNamed(doc, spec.family);
  const weight = nearestWeight(family.weights, spec.weight);
  const font = (size: number) =>
    `${spec.italic ? "italic " : ""}${spec.weight} ${size}px ${cssFamily(family.family, family.fallback)}`;
  let problem: string | null = null;
  try {
    await loadFont(doc, family, weight);
    await document.fonts.load(font(32), spec.text || "a");
  } catch (e) {
    problem = (e as Error).message;
  }
  const space = session.view.getState().photo?.space ?? "srgb";
  const make = (width: number, height: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { colorSpace: space, willReadFrequently: true });
    if (!ctx) throw new Error("There is not enough memory for this.");
    ctx.font = font(spec.size);
    ctx.letterSpacing = `${(spec.spacing / 1000) * spec.size}px`;
    ctx.fontKerning = "normal";
    ctx.fillStyle = spec.color;
    return ctx;
  };
  const pen = make(1, 1);
  const lines = linesOf(spec.text, spec.width, (t) => pen.measureText(t).width);
  const widest = Math.max(0, ...lines.map((l) => l.width));
  const box = spec.width ?? widest;
  const step = spec.size * spec.leading;
  // Point text grows from its anchor: to the right, to both sides or to the left.
  const left = (width: number) => {
    const share = { left: 0, centre: 0.5, right: 1 }[spec.align];
    return spec.width === null ? -width * share : (box - width) * share;
  };
  const from = Math.min(0, ...lines.map((l) => left(l.width)));
  // Letters reach past their widths, more so slanted ones.
  const pad = spec.size * 0.6;
  const corners = [
    { x: from - pad, y: -pad },
    { x: from + Math.max(box, widest) + pad, y: -pad },
    { x: from + Math.max(box, widest) + pad, y: step * lines.length + pad },
    { x: from - pad, y: step * lines.length + pad },
  ].map((p) => onMatrix(matrix, p));
  const x = Math.floor(Math.min(...corners.map((p) => p.x)));
  const y = Math.floor(Math.min(...corners.map((p) => p.y)));
  const width = Math.max(1, Math.ceil(Math.max(...corners.map((p) => p.x))) - x);
  const height = Math.max(1, Math.ceil(Math.max(...corners.map((p) => p.y))) - y);
  if (width * height > LARGEST || Math.max(width, height) > 16_384)
    throw new Error("These words are too large. Make them smaller.");
  const ctx = make(width, height);
  const [a, b, c, d, e, f] = matrix;
  ctx.setTransform(a, b, c, d, e - x, f - y);
  lines.forEach((line, i) => {
    ctx.fillText(line.text, left(line.width), step * i + (step - spec.size) / 2 + spec.size * RISE);
  });
  const { data } = ctx.getImageData(0, 0, width, height, { colorSpace: space });
  return { drawn: { data, at: { x, y, width, height }, matrix }, problem };
}

const last = new Map<string, number>();
/** Draws and sends; of several changes under way only the newest arrives. */
export async function changeText(
  session: Session,
  doc: RuneDocument,
  id: string | null,
  spec: TextSpec,
  matrix: Matrix,
  key?: string,
): Promise<void> {
  const about = id ?? "new";
  const turn = (last.get(about) ?? 0) + 1;
  last.set(about, turn);
  const { drawn, problem } = await drawText(session, doc, spec, matrix);
  if (last.get(about) !== turn) return;
  await session.client.call("setText", id, spec, drawn, key);
  if (problem) throw new Error(problem);
}
/** Words that were stretched with their layer are drawn anew in their new size. */
export async function sharpen(
  session: Session,
  doc: RuneDocument,
  id: string,
  spec: TextSpec,
  matrix: Matrix,
): Promise<void> {
  const { drawn } = await drawText(session, doc, spec, matrix);
  await session.client.call("sharpenText", id, drawn);
}

/** A click with the text tool: into the words that are there, or new ones. */
export async function startText(
  session: Session,
  doc: RuneDocument,
  at: { x: number; y: number },
): Promise<void> {
  const { photo, front } = session.view.getState();
  if (!photo) return;
  for (const l of photo.layers) {
    if (!l.words || !l.visible) continue;
    const box = await session.client.call("extent", l.id);
    const isIn =
      box &&
      at.x >= box.x &&
      at.y >= box.y &&
      at.x < box.x + box.width &&
      at.y < box.y + box.height;
    if (!isIn) continue;
    await session.client.call("choose", l.id, "pixels");
    session.view.setState({ writing: l.id });
    return;
  }
  const size = Math.max(12, Math.round(Math.min(photo.width, photo.height) / 10));
  const [font] = Object.values(doc.dna.font);
  const spec: TextSpec = {
    text: "Text",
    family: font?.family ?? "Inter",
    weight: 400,
    italic: false,
    size,
    color: front,
    align: "left",
    leading: 1.2,
    spacing: 0,
    width: null,
  };
  // The click is where the letters stand, not their upper edge.
  await changeText(session, doc, null, spec, [1, 0, 0, 1, at.x, at.y - size * 0.6]);
  session.view.setState({ writing: session.view.getState().photo?.active ?? null });
}
