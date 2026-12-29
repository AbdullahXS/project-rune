import { alignSound } from "@rune/render/align";
import { SPEECH_RATE, speechSamples } from "@rune/render/speech";

export interface SyncJob {
  files: { file: Blob; duration: number }[];
  /** The one the others are compared with. */
  main: number;
}
export type SyncNews =
  | { step: number }
  /** For each file, seconds after the main one's; null where the sound says nothing. */
  | { at: (number | null)[] }
  | { failed: string };

const tell = (news: SyncNews) => self.postMessage(news);

self.onmessage = async ({ data: { files, main } }: MessageEvent<SyncJob>) => {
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
    tell({ at: lags });
  } catch (error) {
    tell({ failed: String((error as Error)?.message ?? error) });
  }
};
