import { expect, it } from "vitest";
import { stereo } from "../src/audio/mix.ts";
import { PcmReader } from "../src/audio/reader.ts";
import { wavHeader, wavSamples } from "../src/audio/wav.ts";

const RATE = 8000;
const SECONDS = 20;

it("answers reads that overlap, as when the playhead jumps while playing", async () => {
  const data = stereo(RATE * SECONDS);
  for (let i = 0; i < data[0].length; i++) data[0][i] = data[1][i] = i / data[0].length;
  const file = new Blob([
    wavHeader(data[0].length, RATE) as BlobPart,
    wavSamples(data) as BlobPart,
  ]);
  const reader = await PcmReader.open(file);
  if (!reader) throw new Error("no sound");
  const places = [0, 15, 2, 19, 1, 1.5, 10, 0.5].map((s) => s * RATE);
  const answers = await Promise.all(places.map((from) => reader.read(from, from + 2000)));
  answers.forEach((pcm, k) => {
    for (const i of [0, 999, 1999]) {
      const wanted = ((places[k] as number) + i) / data[0].length;
      expect(pcm.data[0][i], `${places[k]} + ${i}`).toBeCloseTo(wanted, 3);
    }
  });
  await reader.dispose();
});
