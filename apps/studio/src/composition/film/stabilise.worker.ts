import type { CameraPath } from "@rune/document";
import { cameraPath } from "@rune/render/camera";

export interface StabiliseJob {
  file: Blob;
  from: number;
  to: number;
}
export type StabiliseNews = { step: number } | { path: CameraPath } | { failed: string };

const tell = (news: StabiliseNews) => self.postMessage(news);
let told = 0;

self.onmessage = async ({ data }: MessageEvent<StabiliseJob>) => {
  try {
    const onStep = (step: number) => {
      const now = performance.now();
      if (now - told < 100) return;
      told = now;
      tell({ step });
    };
    tell({ path: await cameraPath({ ...data, onStep }) });
  } catch (error) {
    tell({ failed: String((error as Error)?.message ?? error) });
  }
};
