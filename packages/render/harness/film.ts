/** Test page for the stage 2 film: makes its footage and sounds, draws and exports it. */
import geist from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import { UNDERTOW_FILES, undertowFilm } from "../samples/undertow.ts";
import { createRenderer, exportSound, exportVideo } from "../src/index.ts";
import type { CompositionRenderer } from "../src/renderer.ts";
import type { RenderAssets } from "../src/types.ts";
import { makeInk, makeSea, makeSound } from "./undertow-files.ts";

const files = new Map<string, Blob>();
const assets: RenderAssets = {
  image: async () => null,
  async font() {
    const face = new FontFace("Geist", `url(${geist})`, { weight: "100 900" });
    document.fonts.add(await face.load());
    return { family: "Geist, sans-serif" };
  },
  media: async (id) => files.get(id) ?? null,
};
const { doc, id } = undertowFilm();

const base64 = async (blob: Blob) => {
  const url = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(",") + 1);
};
let shared: { canvas: HTMLCanvasElement; renderer: CompositionRenderer } | undefined;

const film = {
  /**
   * Makes one file, or takes the one made before. `small` footage is for machines without a
   * graphics chip, where a full-size sea takes seconds a frame.
   */
  async file(name: keyof typeof UNDERTOW_FILES, kept?: boolean, small?: boolean) {
    const how: [number?, (readonly [number, number])?] = small ? [2_000_000, [320, 180]] : [];
    const spec = UNDERTOW_FILES[name];
    let blob: Blob;
    if (kept) blob = await (await fetch(`/kept/${name}`)).blob();
    else if (name === "sea") blob = await makeSea(spec.duration, 24, ...how);
    else if (name === "ink") blob = await makeInk(spec.duration, 30, ...how);
    else blob = await makeSound(name, spec.duration);
    files.set(spec.id, blob);
    return kept ? "" : base64(blob);
  },
  async still(time: number, scale: number) {
    if (!shared) {
      const canvas = document.createElement("canvas");
      document.body.append(canvas);
      shared = { canvas, renderer: createRenderer({ canvas, assets }) as CompositionRenderer };
      shared.renderer.setDocument(doc);
      const { missing } = await shared.renderer.prepare(id);
      if (missing.length) throw new Error(`Missing: ${missing.join(", ")}`);
    }
    const { canvas, renderer } = shared;
    await renderer.ready(id, time);
    renderer.render(id, time, { scale });
    return canvas.toDataURL("image/png").split(",")[1] as string;
  },
  async sound() {
    return base64(await exportSound({ doc, compositionId: id, assets, scale: 1 }));
  },
  async video(scale: number, range?: { start: number; end: number }) {
    const started = performance.now();
    const blob = await exportVideo({
      doc,
      compositionId: id,
      assets,
      scale,
      format: "mp4-h264",
      quality: "high",
      ...(range && { range }),
      onProgress(done, total) {
        if (done % 15) return;
        const s = Math.round((performance.now() - started) / 1000);
        console.log(`${done}/${total}, ${s} s`);
      },
    });
    return { data: await base64(blob), seconds: (performance.now() - started) / 1000 };
  },
};
export type FilmHarness = typeof film;
(window as unknown as { film: FilmHarness }).film = film;
