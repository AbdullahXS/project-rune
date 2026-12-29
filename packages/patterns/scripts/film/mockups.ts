/** Test page of `look-mockups.mjs`: builds a mock-up as Studio does, with pictures from files. */
import { commit, createDocument, createId, type RuneDocument } from "@rune/document";
import { buildMockup } from "../../../../apps/studio/src/stock/mockups/build.ts";
import { MOCKUPS } from "../../../../apps/studio/src/stock/mockups/list.ts";
import { paintFace } from "../../../../apps/studio/src/stock/mockups/paint.ts";
import { type Mesh, writeMesh } from "../../../mesh/src/index.ts";
import { createRenderer } from "../../../render/src/index.ts";
import type { CompositionRenderer } from "../../../render/src/renderer.ts";

const meshes = new Map<string, Mesh>();
let doc: RuneDocument;
let files: Record<string, string> = {};
let renderer: CompositionRenderer | undefined;
let canvas: HTMLCanvasElement | undefined;

/** The picture of a page laid on the face as in Studio. */
async function faceFile(url: string, face: (typeof MOCKUPS)[number]["faces"][number]) {
  const bitmap = await createImageBitmap(await (await fetch(url)).blob());
  const page = document.createElement("canvas");
  page.width = bitmap.width;
  page.height = bitmap.height;
  page.getContext("2d")?.drawImage(bitmap, 0, 0);
  const k = Math.min(1.5, 2400 / Math.max(face.width, face.height));
  const out = paintFace(page, Math.round(face.width * k), Math.round(face.height * k), face);
  return out.toDataURL("image/png");
}

const mock = {
  list: () => MOCKUPS.map(({ id, faces }) => ({ id, faces })),
  async open(id: string, faces: Record<string, string>) {
    const what = MOCKUPS.find((m) => m.id === id);
    if (!what) throw new Error(`No mock-up "${id}"`);
    files = {};
    const pictures: Record<string, string> = {};
    const ops: { type: string; params: unknown }[] = [];
    for (const f of what.faces) {
      const asset = createId("a");
      files[asset] = await faceFile(faces[f.id] ?? (Object.values(faces)[0] as string), f);
      pictures[f.id] = asset;
      const sha256 = [...asset].map((c) => c.charCodeAt(0).toString(16)).join("");
      ops.push({
        type: "asset.add",
        params: {
          asset: {
            id: asset,
            kind: "image",
            name: f.label,
            origin: "generated",
            storage: {
              key: "local/x",
              mime: "image/png",
              bytes: 1,
              width: f.width,
              height: f.height,
              sha256: sha256.padEnd(64, "0").slice(0, 64),
            },
          },
        },
      });
    }
    let n = 0;
    const built = buildMockup(what, pictures, (mesh) => {
      const sha256 = `${(++n).toString(16)}`.padStart(64, "e");
      meshes.set(sha256, mesh);
      const bytes = writeMesh(mesh).length;
      return {
        storage: { key: "local/x", sha256, bytes, mime: "application/x-rune-mesh" },
        stats: { points: mesh.pointCount, faces: mesh.faceCount },
      };
    });
    const made = commit(createDocument({ name: "Look" }), [...ops, ...built.ops] as never, {
      actor: "user",
    });
    if (!made.ok) throw new Error(made.error.message);
    doc = made.doc;
    renderer?.dispose();
    canvas?.remove();
    canvas = document.createElement("canvas");
    document.body.append(canvas);
    renderer = createRenderer({
      canvas,
      assets: {
        image: async (asset) => (files[asset] ? (await fetch(files[asset])).blob() : null),
        font: async () => ({ family: "sans-serif" }),
        mesh: (sha256) => meshes.get(sha256),
      },
    }) as CompositionRenderer;
    renderer.setDocument(doc);
    const { missing } = await renderer.prepare(built.composition.id);
    return { missing, comp: built.composition.id };
  },
  async still(comp: string, time: number, scale: number) {
    if (!renderer || !canvas) throw new Error("Open a mock-up first");
    await renderer.ready(comp, time);
    renderer.render(comp, time, { scale });
    return canvas.toDataURL("image/png").split(",")[1] as string;
  },
};
(window as unknown as { mock: typeof mock }).mock = mock;
