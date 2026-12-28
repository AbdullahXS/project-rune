/** Text as outlines in the project's typeface, for artwork that has to look the same everywhere. */

import geistExt from "@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2?url";
import geist from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import type { Lettering } from "@rune/charts";
import type { RuneDocument } from "@rune/document";
import type { FontFile } from "@rune/render";
import { renderAssets } from "../composition/assets.ts";

let builtIn: Promise<FontFile[]> | null = null;
/** Rune's own typeface comes with the app, so there is always one to draw with. */
function ownFiles(): Promise<FontFile[]> {
  builtIn ??= Promise.all(
    [geist, geistExt].map(async (url) => {
      const answer = await fetch(url);
      if (!answer.ok) throw new Error("The built-in typeface could not be loaded.");
      const bytes = new Uint8Array(await answer.arrayBuffer());
      return { id: url, bytes, weight: [100, 900] as const };
    }),
  ).catch((error) => {
    builtIn = null;
    throw error;
  });
  return builtIn;
}

const round = (v: number) => Math.round(v * 100) / 100 || 0;
const NAMES = { moveTo: "M", lineTo: "L", quadraticCurveTo: "Q", bezierCurveTo: "C" } as const;

export interface Letters {
  write: Lettering;
  /** False when the project's own typeface could not be read and Geist stands in. */
  own: boolean;
  /** Characters without a shape in any of the files, filled in while drawing. */
  missing: ReadonlySet<string>;
}

/** `text` names the characters needed; web fonts are fetched in parts. */
export async function loadLetters(
  doc: RuneDocument,
  font: string | undefined,
  text: string,
): Promise<Letters> {
  const [{ facesFor, letter }, spare] = await Promise.all([
    import("@rune/render/letters"),
    ownFiles(),
  ]);
  const asked = font && doc.dna.font[font] ? font : undefined;
  const files = asked
    ? ((await renderAssets(() => doc)
        .fontFiles?.(asked, { weight: 400, italic: false, text })
        .catch(() => [])) ?? [])
    : [];
  const faces = new Map<number, ReturnType<typeof facesFor>>();
  const cache = new Map<string, ReturnType<Lettering>>();
  const missing = new Set<string>();
  const write: Lettering = (words, size, weight) => {
    const key = `${size}|${weight}|${words}`;
    const known = cache.get(key);
    if (known) return known;
    let list = faces.get(weight);
    if (!list) {
      list = [
        ...(files.length ? facesFor(files, weight, false) : []),
        ...facesFor(spare, weight, false),
      ];
      faces.set(weight, list);
    }
    const set = letter(words, list, false);
    for (const c of set.missing) missing.add(c);
    let d = "";
    for (const unit of set.units) {
      const k = size / unit.face.font.unitsPerEm;
      for (const { glyph, x, y } of unit.glyphs) {
        const [left, up] = [(unit.x + x) * size, y * size];
        for (const { command, args } of glyph.path.commands) {
          if (command === "closePath") d += "Z";
          else {
            const name = NAMES[command as keyof typeof NAMES];
            if (!name) continue;
            const numbers = args.map((v, i) => round(i % 2 ? -(v * k + up) : v * k + left));
            d += name + numbers.join(" ");
          }
        }
      }
    }
    const made = { d, width: (set.lines[0]?.width ?? 0) * size };
    if (cache.size > 5000) cache.clear();
    cache.set(key, made);
    return made;
  };
  return { write, own: !asked || files.length > 0, missing };
}
