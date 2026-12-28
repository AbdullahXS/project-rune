import { countPicture, drawScope, type ScopeColours, type ScopeKind } from "@rune/render/scopes";

export interface ScopeJob {
  picture: ImageBitmap;
  kinds: ScopeKind[];
  colours: ScopeColours;
}
export interface ScopeAnswer {
  pictures: { kind: ScopeKind; image: ImageData }[];
  black: number;
  white: number;
}

const canvas = new OffscreenCanvas(1, 1);
const context = canvas.getContext("2d", { willReadFrequently: true });

self.onmessage = ({ data: job }: MessageEvent<ScopeJob>) => {
  const { width, height } = job.picture;
  canvas.width = width;
  canvas.height = height;
  if (!context) return;
  context.drawImage(job.picture, 0, 0);
  job.picture.close();
  const counts = countPicture(context.getImageData(0, 0, width, height).data, width, height);
  const pictures = job.kinds.map((kind) => {
    const p = drawScope(kind, counts, job.colours);
    return { kind, image: new ImageData(p.data, p.width, p.height) };
  });
  const answer: ScopeAnswer = { pictures, black: counts.black, white: counts.white };
  self.postMessage(answer, { transfer: pictures.map((p) => p.image.data.buffer) });
};
