import { googleFontsHref } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import type { RenderAssets } from "@rune/render";
import { loadWebFonts } from "../editor/export/font-cache.ts";
import { storedMedia } from "../features/assets/media-import.ts";
import { sniffImage } from "../features/assets/sniff.ts";
import { getPlatform } from "../platform/index.ts";
import { liveMesh } from "./mesh/live.ts";

/** Pictures, fonts, footage and 3D files for the renderer, all from this device (web fonts once, then cached). */

type FontToken = RuneDocument["dna"]["font"][string];

const loaded = new Map<string, Promise<boolean>>();
/** One FontFace per file and descriptors: typing asks again, and must not add another. */
const faces = new Map<string, Promise<void>>();

const generic = (font: FontToken | undefined) => font?.fallback ?? "sans-serif";
const familyList = (font: FontToken) => `"${font.family}", ${font.fallback}`;

function addFace(
  id: string,
  family: string,
  source: () => Promise<Uint8Array | null>,
  descriptors: FontFaceDescriptors,
): Promise<void> {
  const key = `${family}|${id}|${Object.values(descriptors).join("|")}`;
  let added = faces.get(key);
  if (!added) {
    added = (async () => {
      const bytes = await source();
      if (!bytes) throw new Error("This font is not on this device.");
      const face = new FontFace(family, new Uint8Array(bytes).buffer, descriptors);
      await face.load();
      document.fonts.add(face);
    })();
    faces.set(key, added);
    added.catch(() => faces.delete(key));
  }
  return added;
}

async function loadAsset(doc: RuneDocument, font: FontToken): Promise<boolean> {
  const asset = font.assetId ? doc.assets[font.assetId] : undefined;
  if (asset?.kind !== "font") return false;
  const [low, high] = [Math.min(...font.weights), Math.max(...font.weights)];
  const { sha256 } = asset.storage;
  await addFace(
    sha256,
    font.family,
    async () => (await getPlatform().blobs.get(sha256))?.bytes ?? null,
    { weight: low === high ? `${low}` : `${low} ${high}` },
  );
  return true;
}

/** The files behind a web font that `text` needs, with what each covers. Null when unreachable. */
async function googleFiles(doc: RuneDocument, font: FontToken, text: string) {
  const href = googleFontsHref({ ...doc.dna, font: { only: font } });
  const fonts = href ? await loadWebFonts(href, text) : null;
  if (!fonts) return null;
  return (fonts.css.match(/@font-face\s*\{[^}]*\}/g) ?? []).flatMap((rule) => {
    const url = /url\((['"]?)([^)'"]+)\1\)/.exec(rule)?.[2];
    const bytes = url && fonts.files.get(url);
    if (!url || !bytes) return [];
    const read = (name: string) => new RegExp(`${name}:\\s*([^;}]+)`).exec(rule)?.[1]?.trim();
    const [weight, style, unicodeRange] = ["font-weight", "font-style", "unicode-range"].map(read);
    return [{ url, bytes, weight, style, unicodeRange }];
  });
}

async function loadGoogle(doc: RuneDocument, font: FontToken, text: string): Promise<boolean> {
  const files = await googleFiles(doc, font, text);
  if (!files) return false;
  for (const { url, bytes, weight, style, unicodeRange } of files) {
    await addFace(url, font.family, async () => bytes, {
      ...(weight && { weight }),
      ...(style && { style }),
      ...(unicodeRange && { unicodeRange }),
    });
  }
  return true;
}

const weights = (value: string | undefined): [number, number] => {
  const [low = 400, high = low] = (value ?? "").split(/\s+/).map(Number).filter(Boolean);
  return [low, high];
};

/**
 * The same for files that carry the pictures themselves, such as Lottie: without place, camera and
 * editing notes. What is only drawn from does not need it.
 */
export function exportedAssets(getDoc: () => RuneDocument): RenderAssets {
  return {
    ...renderAssets(getDoc),
    async image(assetId) {
      const doc = getDoc();
      const asset = doc.assets[assetId];
      if (asset?.kind !== "image") return null;
      const { outgoingFile } = await import("../editor/export/outgoing.ts");
      const bytes = await outgoingFile(doc, asset);
      // A picture that had to be drawn anew may have become another kind of file.
      return bytes
        ? new Blob([new Uint8Array(bytes)], { type: sniffImage(bytes) ?? asset.storage.mime })
        : null;
    },
  };
}

export function renderAssets(getDoc: () => RuneDocument): RenderAssets {
  return {
    media: storedMedia(getDoc),
    mesh: liveMesh,
    async file(assetId) {
      const asset = getDoc().assets[assetId];
      if (
        asset?.kind !== "model" &&
        asset?.kind !== "environment" &&
        asset?.kind !== "mesh" &&
        asset?.kind !== "look"
      ) {
        return null;
      }
      return (await getPlatform().blobs.getFile(asset.storage.sha256)) ?? null;
    },
    async fontFiles(key, face) {
      const doc = getDoc();
      const font = doc.dna.font[key];
      if (font?.source === "asset") {
        const asset = font.assetId ? doc.assets[font.assetId] : undefined;
        if (asset?.kind !== "font") return [];
        const { sha256 } = asset.storage;
        const stored = await getPlatform().blobs.get(sha256);
        return stored ? [{ id: sha256, bytes: stored.bytes }] : [];
      }
      // An installed font's outlines cannot be read by a page.
      if (font?.source !== "google") return [];
      const files = await googleFiles(doc, font, face.text).catch(() => null);
      return (files ?? []).map(({ url, bytes, weight, style, unicodeRange }) => ({
        id: url,
        bytes,
        weight: weights(weight),
        italic: style === "italic",
        ...(unicodeRange && { unicodeRange }),
      }));
    },
    async image(assetId) {
      const asset = getDoc().assets[assetId];
      if (asset?.kind !== "image") return null;
      const blob = await getPlatform().blobs.get(asset.storage.sha256);
      return blob ? new Blob([new Uint8Array(blob.bytes)], { type: asset.storage.mime }) : null;
    },
    async font(key, face) {
      const doc = getDoc();
      const font = doc.dna.font[key];
      if (!font || font.source === "system") {
        return { family: font ? familyList(font) : generic(font) };
      }
      // Which characters matter decides which web font files are needed.
      const characters = [...new Set(face.text)].sort().join("");
      const file = font.assetId ? doc.assets[font.assetId] : undefined;
      const id = [
        font.source,
        font.family,
        font.weights.join(","),
        // A file holds all its characters; a web font is fetched in subsets.
        font.source === "asset" ? (file?.kind === "font" ? file.storage.sha256 : "") : characters,
      ].join(":");
      let ready = loaded.get(id);
      if (!ready) {
        ready = (
          font.source === "asset" ? loadAsset(doc, font) : loadGoogle(doc, font, face.text)
        ).catch(() => false);
        loaded.set(id, ready);
      }
      const ok = await ready;
      // A failure is tried again next time: the connection may be back.
      if (!ok) loaded.delete(id);
      return ok ? { family: familyList(font) } : { family: generic(font), missing: font.family };
    },
  };
}
