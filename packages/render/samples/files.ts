/** Page of `make-files.mjs`: footage as H.264, sounds as Opus, small enough to come with the app. */
import { AudioSample, AudioSampleSource, BufferTarget, OggOutputFormat, Output } from "mediabunny";
import { makeInk, makeSea } from "../harness/undertow-files.ts";
import { UNDERTOW_FILES, type UndertowFile } from "./undertow.ts";
import { SOUND_RATE, type UndertowSound, undertowSound } from "./undertow-sounds.ts";

async function sound(name: UndertowSound, seconds: number): Promise<Blob> {
  const target = new BufferTarget();
  const output = new Output({ format: new OggOutputFormat(), target });
  const source = new AudioSampleSource({ codec: "opus", bitrate: 128_000 });
  output.addAudioTrack(source);
  await output.start();
  const sample = new AudioSample({
    data: undertowSound(name, seconds),
    format: "f32-planar",
    numberOfChannels: 2,
    sampleRate: SOUND_RATE,
    timestamp: 0,
  });
  await source.add(sample);
  sample.close();
  await output.finalize();
  return new Blob([target.buffer as ArrayBuffer]);
}

const make = {
  names: Object.keys(UNDERTOW_FILES),
  async file(name: UndertowFile): Promise<[string, string]> {
    const { duration } = UNDERTOW_FILES[name];
    const blob =
      name === "sea"
        ? await makeSea(duration, 24, 7_000_000)
        : name === "ink"
          ? await makeInk(duration, 30, 4_000_000)
          : await sound(name, duration);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 32768)
      text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return [btoa(text), name === "sea" || name === "ink" ? "mp4" : "ogg"];
  },
};
(window as unknown as { make: typeof make }).make = make;
