/** Test page for the films of stages 3 and 4: draws and exports them. `?film=cinder` picks one. */
import geist from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import { cinderFilm } from "../samples/cinder.ts";
import { vesperFilm } from "../samples/vesper.ts";
import { createRenderer, exportVideo } from "../src/index.ts";
import type { CompositionRenderer } from "../src/renderer.ts";
import type { RenderAssets } from "../src/types.ts";

const assets: RenderAssets = {
  image: async () => null,
  async font() {
    const face = new FontFace("Geist", `url(${geist})`, { weight: "100 900" });
    document.fonts.add(await face.load());
    return { family: "Geist, sans-serif" };
  },
  async fontFiles() {
    const bytes = new Uint8Array(await (await fetch(geist)).arrayBuffer());
    return [{ id: "geist-latin", bytes, weight: [100, 900] as const }];
  },
};
const { doc, id } = location.search.includes("cinder") ? cinderFilm() : vesperFilm();
const base64 = async (blob: Blob) => {
  const url = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(",") + 1);
};
let shared: { canvas: HTMLCanvasElement; renderer: CompositionRenderer } | undefined;

const vesper = {
  async still(time: number, scale: number, sceneSamples: number) {
    if (!shared) {
      const canvas = document.createElement("canvas");
      document.body.append(canvas);
      shared = { canvas, renderer: createRenderer({ canvas, assets }) as CompositionRenderer };
      shared.renderer.setDocument(doc);
      const { missing } = await shared.renderer.prepare(id);
      if (missing.length) throw new Error(`Missing: ${missing.join(", ")}`);
    }
    const { canvas, renderer } = shared;
    renderer.render(id, time, { scale, sceneSamples });
    return canvas.toDataURL("image/png").split(",")[1] as string;
  },
  async video(scale: number, quality: "standard" | "high" | "master") {
    const started = performance.now();
    const blob = await exportVideo({
      doc,
      compositionId: id,
      assets,
      scale,
      format: "mp4-h264",
      quality,
      onProgress(done, total) {
        if (done % 15) return;
        const s = Math.round((performance.now() - started) / 1000);
        console.log(`${done}/${total}, ${s} s`);
      },
    });
    return { data: await base64(blob), seconds: (performance.now() - started) / 1000 };
  },
};
export type VesperHarness = typeof vesper;
(window as unknown as { vesper: VesperHarness }).vesper = vesper;
