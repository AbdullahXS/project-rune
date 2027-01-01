/** Pictures on the start page: one project with a page for each, as large as the picture. */
import { commit, createDocument, createId, type ImageAsset, type Operation } from "@rune/document";
import { pageOps } from "@rune/import";
import { FRAME_GAP } from "../editor/frames/layout.ts";
import { freeSlug } from "../editor/pages/page-commands.ts";
import { importImage } from "../features/assets/import.ts";
import { sniffImage } from "../features/assets/sniff.ts";
import { getPlatform } from "../platform/index.ts";
import { firstBytes } from "./kind.ts";

const MOST = 100;
const LONGEST = 4096;

export async function picturesAsProject(
  files: readonly File[],
): Promise<{ id: string | null; problems: string[] }> {
  const problems: string[] = [];
  const release = getPlatform().blobs.holdForEditor();
  try {
    const pictures: ImageAsset[] = [];
    for (const file of files.slice(0, MOST)) {
      const head = await firstBytes(file, 32);
      const known = sniffImage(head) || /\.(dng|cr2|nef|arw|raf|orf|rw2|pef|cr3)$/i.test(file.name);
      if (!known) {
        problems.push(
          `Could not import "${file.name}". Rune opens .rune, PSD, PDF, SVG and picture files.`,
        );
        continue;
      }
      const made = await importImage(file);
      if (made.ok) pictures.push(made.asset);
      const said = made.ok ? made.note : made.message;
      if (said) problems.push(said);
    }
    if (files.length > MOST) problems.push(`Only the first ${MOST} pictures were imported.`);
    const [first] = pictures;
    if (!first) return { id: null, problems };
    let doc = createDocument({ name: first.name, kind: "graphic" });
    const blank = doc.pageOrder[0] as string;
    const columns = Math.ceil(Math.sqrt(pictures.length));
    const sizes = pictures.map(({ storage }) => {
      const k = Math.min(1, LONGEST / Math.max(storage.width, storage.height));
      return {
        width: Math.max(1, Math.round(storage.width * k)),
        height: Math.max(1, Math.round(storage.height * k)),
      };
    });
    const cell = {
      x: Math.max(...sizes.map((s) => s.width)) + FRAME_GAP,
      y: Math.max(...sizes.map((s) => s.height)) + FRAME_GAP,
    };
    pictures.forEach((asset, i) => {
      const { width, height } = sizes[i] as { width: number; height: number };
      const { ops } = pageOps(
        {
          name: asset.name,
          width,
          height,
          background: null,
          parts: [
            {
              kind: "picture",
              name: asset.name,
              picture: "it",
              box: { x: 0, y: 0, width, height },
            },
          ],
        },
        {
          pictures: new Map([["it", asset]]),
          font: () => {
            throw new Error("A picture has no text");
          },
        },
        {
          slug: freeSlug(doc, asset.name),
          position: {
            x: (i % columns) * cell.x,
            y: Math.floor(i / columns) * cell.y,
          },
        },
      );
      const all: Operation[] = [
        { type: "asset.add", params: { asset } },
        ...ops,
        ...(i === 0 ? [{ type: "page.delete" as const, params: { pageId: blank } }] : []),
      ];
      const made = commit(doc, all, { actor: "user", ids: createId });
      if (!made.ok) throw new Error(made.error.message);
      doc = made.doc;
    });
    await getPlatform().projects.put(doc);
    return { id: doc.id, problems };
  } finally {
    release();
  }
}
