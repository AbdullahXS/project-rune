import type { CameraPath, Stabilise } from "@rune/document";
import { steadyOf } from "@rune/motion";
import { type Followed, followPoint } from "@rune/render/track";

export interface TrackJob {
  file: Blob;
  times: number[];
  x: number;
  y: number;
  radius: number;
  /** How the footage is stabilised, the path of its camera, and its size. */
  steady?: [Stabilise, CameraPath, number, number] | undefined;
}
export type TrackNews = { step: number } | Followed | { failed: string };

const tell = (news: TrackNews) => self.postMessage(news);
let told = 0;

self.onmessage = async ({ data }: MessageEvent<TrackJob>) => {
  try {
    const onStep = (step: number) => {
      const now = performance.now();
      if (now - told < 100) return;
      told = now;
      tell({ step });
    };
    const steady = data.steady && steadyOf(...data.steady);
    tell(await followPoint({ ...data, steady, onStep }));
  } catch (error) {
    tell({ failed: String((error as Error)?.message ?? error) });
  }
};
