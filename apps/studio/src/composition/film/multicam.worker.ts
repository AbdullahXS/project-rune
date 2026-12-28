import { alignSound } from "@rune/render/align";
import { SPEECH_RATE, speechSamples } from "@rune/render/speech";

export interface SyncJob {
  files: { file: Blob; duration: number }[];
}
export type SyncNews =
  | { step: number }
  /** For each file, seconds after the first one's; null where the sound says nothing. */
  | { at: (number | null)[] }
  | { failed: string };

const tell = (news: SyncNews) => self.postMessage(news);

self.onmessage = async ({ data: { files } }: MessageEvent<SyncJob>) => {
  try {
    // Listening takes most of the time; matching a little at the end.
    const total = files.length * 1.3;
    let done = 0;
    const listen = async ({ file, duration }: SyncJob["files"][number]) => {
      const sound = await speechSamples(file, duration, {
        onProgress: (share) => tell({ step: (done + share) / total }),
      });
      done++;
      return sound;
    };
    // The longest recording shares the most with the others.
    const main = files.reduce(
      (best, f, i) => (f.duration > (files[best]?.duration ?? 0) ? i : best),
      0,
    );
    const reference = await listen(files[main] as SyncJob["files"][number]);
    const lags: (number | null)[] = [];
    for (const [i, file] of files.entries()) {
      if (i === main) {
        lags.push(reference ? 0 : null);
        continue;
      }
      const sound = await listen(file);
      const got = sound && reference && alignSound(reference, sound, SPEECH_RATE);
      lags.push(got?.found ? got.seconds : null);
    }
    const first = lags[0];
    tell({
      at: lags.map((lag) =>
        lag === null || first === null || first === undefined ? null : lag - first,
      ),
    });
  } catch (error) {
    tell({ failed: String((error as Error)?.message ?? error) });
  }
};
