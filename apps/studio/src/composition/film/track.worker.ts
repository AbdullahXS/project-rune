import { type Followed, followPoint } from "@rune/render/track";

export interface TrackJob {
  file: Blob;
  times: number[];
  x: number;
  y: number;
  radius: number;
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
    tell(await followPoint({ ...data, onStep }));
  } catch (error) {
    tell({ failed: String((error as Error)?.message ?? error) });
  }
};
