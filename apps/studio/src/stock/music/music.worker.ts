/** Writes and plays music and the sound of places, away from the interface. */
import { type MusicRequest, type PlaceRequest, playMusic, playPlace } from "@rune/generate";

export type SoundRequest = { music: MusicRequest } | { place: PlaceRequest };
export interface Made {
  file: Blob;
  /** Loudest moment of each of `PEAKS` equal stretches, 0..1, to draw it with. */
  peaks: number[];
}
export type MusicReply = { progress: number } | Made | { error: string };
const PEAKS = 160;

const post = (reply: MusicReply) => self.postMessage(reply);

self.onmessage = ({ data }: MessageEvent<SoundRequest>) => {
  try {
    const run = "music" in data ? playMusic(data.music) : playPlace(data.place);
    let step = run.next();
    let told = 0;
    while (!step.done) {
      if (step.value - told >= 0.02) {
        told = step.value;
        post({ progress: told });
      }
      step = run.next();
    }
    const samples = new Int16Array(step.value.buffer, 44);
    const each = Math.ceil(samples.length / PEAKS);
    const peaks = Array.from({ length: PEAKS }, (_, k) => {
      let top = 0;
      for (let i = k * each; i < Math.min(samples.length, (k + 1) * each); i++)
        top = Math.max(top, Math.abs(samples[i] as number));
      return top / 32768;
    });
    post({ file: new Blob([step.value], { type: "audio/wav" }), peaks });
  } catch (error) {
    post({ error: error instanceof Error ? error.message : "The music could not be made" });
  }
};
