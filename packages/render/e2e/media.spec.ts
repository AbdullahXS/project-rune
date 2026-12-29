import { expect, type Page, test } from "@playwright/test";
import type { MediaHarness } from "../harness/media.ts";
import type { FileSpec } from "../harness/media-files.ts";
import { normalGrey } from "../src/footage/hdr.ts";
import { composition, document, layer, shape, v } from "./scene.ts";

declare global {
  interface Window {
    media: MediaHarness;
  }
}

// A stand-in audio device, so that the audio clock runs on a machine without speakers.
test.use({
  launchOptions: { args: ["--enable-gpu", "--ignore-gpu-blocklist", "--disable-audio-output"] },
});

const id = "k_main0000";
let page: Page;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") console.log(`page: ${message.text()}`);
  });
  page.on("pageerror", (error) => console.log(`page: ${error.message}`));
  await page.goto("/media.html");
  await page.waitForFunction(() => Boolean(window.media));
});
test.afterAll(() => page.close());

const make = (name: string, spec: FileSpec) =>
  page.evaluate(([n, s]) => window.media.make(n as string, s as FileSpec), [name, spec] as const);

const steady = (fps: number, count: number) => Array.from({ length: count }, (_, n) => n / fps);

interface AssetSpec {
  kind: "video" | "audio";
  duration: number;
  fps?: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
}

/** A document whose compositions use the named files. */
function scene(
  comp: ReturnType<typeof composition>,
  files: Record<string, AssetSpec>,
): ReturnType<typeof document> {
  const doc = document(comp);
  for (const [name, spec] of Object.entries(files)) {
    const { kind, duration, fps = 30, width = 320, height = 180, hasAudio = false } = spec;
    (doc.assets as Record<string, unknown>)[name] = {
      id: name,
      kind,
      name: `${name} file`,
      origin: "upload",
      storage: {
        key: name,
        bytes: 1,
        duration,
        sha256: name,
        mime: kind === "video" ? "video/mp4" : "audio/wav",
        ...(kind === "video" && { width, height, fps, hasAudio }),
      },
    };
  }
  return doc;
}

const media = (type: "video" | "audio", assetId: string, extra = {}, props = {}) =>
  layer(
    type,
    { assetId, offset: 0, speed: 1, volume: v(1), fadeIn: 0, fadeOut: 0, ...props },
    { position: [160, 90], end: 600, ...extra },
  );

const stage = (layers: ReturnType<typeof layer>[], extra: object = {}) =>
  composition(layers, { width: 320, height: 180, duration: 4, ...extra });

const NTSC = [
  ["23.976", 24000 / 1001],
  ["25", 25],
  ["29.97", 30000 / 1001],
  ["60", 60],
] as const;

for (const [format, codec] of [
  ["mp4", "avc"],
  ["webm", "vp9"],
] as const) {
  for (const [label, fps] of NTSC) {
    test(`the right frame at exact times: ${format} at ${label} fps`, async () => {
      const name = `v_${format}_${label}`;
      const count = 130;
      await make(name, { container: format, video: { codec, times: steady(fps, count) } });
      const doc = scene(stage([media("video", name)], { fps, duration: count / fps }), {
        [name]: { kind: "video", duration: count / fps, fps },
      });
      // In order, then jumping back and far ahead, then in the middle of a frame.
      const frames = [...Array.from({ length: 40 }, (_, n) => n), 100, 3, 129, 0, 64, 63, 65, 31];
      const times = frames.map((n) => n / fps);
      const middle = [10, 77].map((n) => (n + 0.5) / fps);
      const got = await page.evaluate((a) => window.media.numbers(a.doc as never, a.id, a.times), {
        doc,
        id,
        times: [...times, ...middle],
      });
      expect(got).toEqual([...frames, 10, 77]);
    });
  }
}

test("a variable frame rate: each frame from its own start until the next", async () => {
  const times = [0, 0.04, 0.1, 0.11, 0.2, 0.35, 0.36, 0.37, 0.6, 1, 1.02, 1.5, 2, 2.9, 3];
  await make("v_vfr", { container: "mp4", video: { codec: "avc", times } });
  const doc = scene(stage([media("video", "v_vfr")]), {
    v_vfr: { kind: "video", duration: 3.1, fps: 5 },
  });
  const probes: [number, number][] = times.flatMap((t, n): [number, number][] => {
    const next = times[n + 1] ?? t + 0.1;
    return [
      [t + 0.0005, n],
      [next - 0.001, n],
    ];
  });
  const got = await page.evaluate((a) => window.media.numbers(a.doc as never, a.id, a.times), {
    doc,
    id,
    times: probes.map(([t]) => t),
  });
  expect(got).toEqual(probes.map(([, n]) => n));
});

/** Forwards for a second, still for half a one, back at double speed, and on slowly. */
const winding = {
  v: 0.5,
  keys: [
    { t: 0, v: 0.5 },
    { t: 1, v: 1.5 },
    { t: 1.5, v: 1.5 },
    { t: 2, v: 0.5 },
    { t: 4, v: 1.5 },
  ],
};
const windingAt = (t: number) =>
  t < 1 ? 0.5 + t : t < 1.5 ? 1.5 : t < 2 ? 1.5 - (t - 1.5) * 2 : 0.5 + (t - 2) / 2;

test("footage along a curve: still, backwards and slow, the same in the preview and the film", async () => {
  await make("v_wind", { container: "mp4", video: { codec: "avc", times: steady(30, 90) } });
  const comp = stage([media("video", "v_wind", {}, { time: winding })], { fps: 30, duration: 4 });
  const doc = scene(comp, { v_wind: { kind: "video", duration: 3, fps: 30 } });
  // Half a frame on, so that no rounding of a boundary decides.
  const times = Array.from({ length: 120 }, (_, n) => n / 30);
  const want = times.map((t) => Math.floor(windingAt(t) * 30 + 0.02));
  const got = await page.evaluate((a) => window.media.numbers(a.doc as never, a.id, a.times), {
    doc,
    id,
    times,
  });
  expect(got).toEqual(want);
  const film = await page.evaluate((a) => window.media.watched(a.doc as never, a.id), { doc, id });
  expect(film.numbers).toEqual(want);
});

test("backwards through a long group of pictures takes a few passes, not one for each frame", async () => {
  await make("v_back", {
    container: "mp4",
    video: { codec: "avc", times: steady(30, 300), width: 1280, height: 720, group: 10 },
  });
  const time = {
    v: 9.9,
    keys: [
      { t: 0, v: 9.9 },
      { t: 9, v: 0.9 },
    ],
  };
  const comp = stage([media("video", "v_back", { scale: [0.25, 0.25] }, { time })], {
    fps: 30,
    duration: 9,
  });
  const doc = scene(comp, {
    v_back: { kind: "video", duration: 10, fps: 30, width: 1280, height: 720 },
  });
  const times = Array.from({ length: 240 }, (_, n) => (n + 0.5) / 30);
  const began = Date.now();
  const got = await page.evaluate((a) => window.media.numbers(a.doc as never, a.id, a.times), {
    doc,
    id,
    times,
  });
  const seconds = (Date.now() - began) / 1000;
  console.log(`240 frames backwards in ${seconds.toFixed(1)} s`);
  expect(got).toEqual(times.map((t) => Math.floor((9.9 - t) * 30 + 1e-6)));
  expect(seconds).toBeLessThan(40);
});

test("sound follows the curve: a click is heard whenever the curve passes it", async () => {
  await make("a_wind", {
    container: "wav",
    sound: { codec: "pcm-s16", seconds: 3, clicks: [1] },
  });
  const file = { a_wind: { kind: "audio" as const, duration: 3 } };
  const heard = async (props: object) => {
    const comp = stage([media("audio", "a_wind", {}, { time: winding, ...props })], {
      duration: 4,
    });
    const out = await page.evaluate((a) => window.media.wav(a.doc as never, a.id), {
      doc: scene(comp, file),
      id,
    });
    if ("error" in out) throw new Error(out.error);
    return out.clicks;
  };
  for (const keepPitch of [undefined, true]) {
    const clicks = await heard({ keepPitch });
    // Forwards at 0.5, backwards at 1.75 and slowly at 3.
    expect(clicks).toHaveLength(3);
    [0.5, 1.75, 3].forEach((t, i) => {
      expect(Math.abs((clicks[i] ?? -9) - t), `${clicks}`).toBeLessThan(keepPitch ? 0.045 : 0.03);
    });
  }
});

test("along a curve the preview plays what the film gets, sample by sample", async () => {
  await make("a_tone", {
    container: "wav",
    sound: { codec: "pcm-s16", seconds: 3, tone: 440 },
  });
  for (const keepPitch of [undefined, true]) {
    const comp = stage([media("audio", "a_tone", {}, { time: winding, keepPitch })], {
      duration: 4,
    });
    const doc = scene(comp, { a_tone: { kind: "audio" as const, duration: 3 } });
    const heard = await page.evaluate((a) => window.media.play(a.doc as never, a.id, 0.7, 1), {
      doc,
      id,
    });
    console.log(
      `preview against film, pitch ${keepPitch ? "kept" : "follows"}: ${heard.seconds.toFixed(2)} s, ` +
        `loudest ${heard.loudest.toFixed(3)}, largest difference ${heard.apart.toExponential(1)}`,
    );
    expect(heard.seconds).toBeGreaterThan(1);
    expect(heard.loudest).toBeGreaterThan(0.1);
    expect(heard.apart).toBeLessThan(1e-4);
  }
});

test("trim, speed and looping pick the frames the schedule says", async () => {
  await make("v_trim", { container: "mp4", video: { codec: "avc", times: steady(30, 30) } });
  const doc = scene(
    stage([media("video", "v_trim", { start: 0.5 }, { offset: 0.2, speed: 2, loop: true })]),
    { v_trim: { kind: "video", duration: 1 } },
  );
  const at = [0.5, 0.6, 0.9, 1.41, 2.5];
  const got = await page.evaluate((a) => window.media.numbers(a.doc as never, a.id, a.times), {
    doc,
    id,
    times: at,
  });
  expect(got).toEqual(at.map((t) => Math.floor(((((t - 0.5) * 2 + 0.2) % 1) + 1e-9) * 30)));
});

test("preview never waits, and settles on the last moment asked for", async () => {
  await make("v_scrub", { container: "mp4", video: { codec: "avc", times: steady(30, 150) } });
  const doc = scene(stage([media("video", "v_scrub")], { duration: 5 }), {
    v_scrub: { kind: "video", duration: 5 },
  });
  const times = [0, 4, 1, 3.5, 0.2, 2, 4.5, 0.5, 71 / 30];
  const got = await page.evaluate((a) => window.media.scrub(a.doc as never, a.id, a.times), {
    doc,
    id,
    times,
  });
  console.log(`scrub: ${times.length} renders took ${got.blocked.toFixed(1)} ms`);
  expect(got.shown).toBe(71);
  expect(got.blocked).toBeLessThan(500);
});

test("rotated footage is shown upright", async () => {
  await make("v_turn", {
    container: "mp4",
    video: { codec: "avc", times: steady(30, 5), width: 320, height: 180, rotation: 90 },
  });
  const probe = await page.evaluate(() => window.media.probe("v_turn"));
  expect(probe).toMatchObject({ kind: "video", width: 180, height: 320, mime: "video/mp4" });
  const doc = scene(
    composition([media("video", "v_turn", { position: [90, 160] })], {
      width: 180,
      height: 320,
    }),
    { v_turn: { kind: "video", duration: 5 / 30, width: 180, height: 320 } },
  );
  // Turned clockwise, the frame's bottom band (dark, under the number) ends up on the left.
  const got = await page.evaluate((a) => window.media.colours(a.doc as never, a.id, a.points), {
    doc,
    id,
    points: [
      [20, 100],
      [135, 5],
    ] as [number, number][],
  });
  expect(got.colours[0]?.[2]).toBeGreaterThan(40);
  expect(got.colours[0]?.[2]).toBeLessThan(90);
  // The first columns of the number (all 0 in frame 0) run down the right side.
  expect(got.colours[1]?.[0]).toBeLessThan(20);
});

test("see-through footage lets what lies below it through, softly at its edge", async () => {
  await make("v_clear", {
    container: "webm",
    video: { codec: "vp9", times: steady(30, 8), width: 320, height: 180, clear: true },
  });
  const under = shape([320, 180], "#0040ff", { position: [160, 90] });
  const doc = scene(stage([under, media("video", "v_clear")]), {
    v_clear: { kind: "video", duration: 8 / 30 },
  });
  const got = await page.evaluate((a) => window.media.colours(a.doc as never, a.id, a.points), {
    doc,
    id,
    points: [
      [160, 90],
      [20, 20],
      [300, 160],
    ] as [number, number][],
  });
  const near = (seen: number[] | undefined, want: number[]) =>
    want.forEach((n, i) => {
      expect(Math.abs((seen?.[i] ?? -99) - n), `${seen} is not ${want}`).toBeLessThan(6);
    });
  // Half of the disc over blue, and blue alone where the footage has nothing.
  near(got.colours[0], [128, 72, 128]);
  near(got.colours[1], [0, 64, 255]);
  near(got.colours[2], [0, 64, 255]);
});

for (const { transfer, codec, bits } of [
  { transfer: "pq", codec: "vp9", bits: 8 },
  { transfer: "hlg", codec: "vp9", bits: 8 },
  { transfer: "hlg", codec: "vp9", bits: 10 },
  { transfer: "pq", codec: "av1", bits: 10 },
] as const) {
  const kind = transfer === "pq" ? "PQ" : "HLG";
  // The page keeps open files by name.
  const name = `v_${transfer}_${bits}`;
  test(`HDR footage has normal brightness: ${kind}, ${bits} bits`, async () => {
    // Black, a dark grey, skin, white paper, a lamp and the sun.
    const signals =
      transfer === "pq" ? [0, 0.3, 0.45, 0.58, 0.7, 0.9] : [0, 0.2, 0.5, 0.75, 0.9, 1];
    try {
      await make(name, {
        container: codec === "av1" ? "mp4" : "webm",
        video: {
          codec,
          times: steady(30, 6),
          width: 384,
          height: 180,
          hdr: { transfer, signals, bits },
        },
      });
    } catch (error) {
      test.skip(true, `This device does not encode it: ${(error as Error).message}`);
    }
    expect(await page.evaluate((n) => window.media.hdr(n), name)).toBe(kind);
    const doc = scene(stage([media("video", name, { position: [192, 90] })], { width: 384 }), {
      [name]: { kind: "video", duration: 0.2, width: 384 },
    });
    const got = await page.evaluate((a) => window.media.colours(a.doc as never, a.id, a.points), {
      doc,
      id,
      points: signals.map((_, i) => [32 + i * 64, 90] as [number, number]),
    });
    signals.forEach((signal, i) => {
      const want = normalGrey(signal, kind) * 255;
      for (const seen of got.colours[i] ?? [-99]) {
        expect(Math.abs(seen - want), `${signal}: ${seen} is not ${want}`).toBeLessThan(5);
      }
    });
    const [black = 99, , , paper = 0, lamp = 0, sun = 0] = got.colours.map((c) => c[0]);
    expect(black).toBeLessThan(4);
    // Paper is nearly white, and what is brighter can still be told apart.
    expect(paper).toBeGreaterThan(225);
    expect(lamp).toBeGreaterThan(paper + 5);
    expect(sun).toBeGreaterThan(250);
  });
}

const offsets = (a: number[], b: number[]) => a.map((t, i) => t - (b[i] as number));

for (const format of ["mp4-h264", "webm-vp9"] as const) {
  test(`a 60 s film with sound: clicks on the flashes from start to end, ${format}`, async () => {
    test.setTimeout(420_000);
    const at = [0.5, 30, 59.5];
    await make("v_long", {
      container: "mp4",
      video: { codec: "avc", times: steady(30, 1800), flashes: at.map((t) => t * 30) },
      sound: { codec: "pcm-s16", seconds: 60, clicks: at },
    });
    const doc = scene(stage([media("video", "v_long")], { duration: 60 }), {
      v_long: { kind: "video", duration: 60, hasAudio: true },
    });
    const out = await page.evaluate((a) => window.media.film(a.doc as never, a.id, a.format), {
      doc,
      id,
      format,
    });
    if ("error" in out) throw new Error(out.error);
    const drift = offsets(out.clicks ?? [], out.flashes);
    console.log(
      `${format}: ${out.frames} frames in ${out.seconds.toFixed(1)} s, ${out.audio?.codec} ` +
        `${out.audio?.seconds.toFixed(3)} s, click minus flash (ms): ` +
        drift.map((d) => (d * 1000).toFixed(2)).join(", "),
    );
    expect(out.frames).toBe(1800);
    expect(out.flashes).toHaveLength(3);
    expect(out.clicks).toHaveLength(3);
    // One AAC frame is 1024 samples, one Opus frame 960.
    for (const d of drift) expect(Math.abs(d)).toBeLessThan(1024 / 48000);
    expect(Math.abs((drift[2] as number) - (drift[0] as number))).toBeLessThan(0.002);
    expect(Math.abs((out.audio?.seconds ?? 0) - 60)).toBeLessThan(0.1);
  });
}

test("a film without sound has no audio track", async () => {
  await make("v_mute", { container: "mp4", video: { codec: "avc", times: steady(30, 30) } });
  const doc = scene(stage([media("video", "v_mute")], { duration: 1 }), {
    v_mute: { kind: "video", duration: 1, hasAudio: false },
  });
  const out = await page.evaluate((a) => window.media.film(a.doc as never, a.id, "mp4-h264"), {
    doc,
    id,
  });
  expect(out).toMatchObject({ frames: 30, audio: null });
});

test("sound alone as WAV, sample accurate with offsets and speed", async () => {
  await make("a_click", {
    container: "wav",
    sound: { codec: "pcm-s16", seconds: 4, clicks: [0.5, 2] },
  });
  await make("a_slow", {
    container: "wav",
    sound: { codec: "pcm-s16", seconds: 4, clicks: [1], rate: 44100 },
  });
  const doc = scene(
    stage([
      media("audio", "a_click", { start: 0.25 }),
      media("audio", "a_slow", { start: 0 }, { speed: 0.5, offset: 0.25 }),
    ]),
    { a_click: { kind: "audio", duration: 4 }, a_slow: { kind: "audio", duration: 4 } },
  );
  const out = await page.evaluate((a) => window.media.wav(a.doc as never, a.id), { doc, id });
  if ("error" in out) throw new Error(out.error);
  expect(out.rate).toBe(48000);
  expect(out.length).toBe(4 * 48000);
  // 0.25 + 0.5; (1 - 0.25) / 0.5; 0.25 + 2.
  expect(out.clicks).toHaveLength(3);
  [0.75, 1.5, 2.25].forEach((t, i) => {
    expect(Math.abs((out.clicks[i] as number) - t)).toBeLessThan(0.001);
  });
});

test("a looped sound has no click at its seams, offline or while playing", async () => {
  // 440 Hz over 0.2513 s ends mid-wave, so an unsmoothed seam would jump.
  await make("a_loop", {
    container: "wav",
    sound: { codec: "pcm-s16", seconds: 0.2513, tone: 440 },
  });
  const doc = scene(stage([media("audio", "a_loop", {}, { loop: true })]), {
    a_loop: { kind: "audio", duration: 0.2513 },
  });
  const natural = 0.5 * 2 * Math.sin((Math.PI * 440) / 48000);
  const mix = await page.evaluate((a) => window.media.mix(a.doc as never, a.id), { doc, id });
  console.log(`loop: largest step ${mix.step.toFixed(4)}, the tone's own ${natural.toFixed(4)}`);
  expect(mix.rms).toBeGreaterThan(0.3);
  expect(mix.step).toBeLessThan(natural * 1.3);
  const played = await page.evaluate(
    (a) => window.media.play(a.doc as never, a.id, 0.1, 1.6, { start: 0.1, end: 0.8 }),
    { doc, id },
  );
  console.log(`playing: ${JSON.stringify({ ...played, clicks: undefined })}`);
  expect(played.gaps).toBe(0);
  expect(played.step).toBeLessThan(natural * 1.3);
  expect(played.seconds).toBeGreaterThan(1.6);
  // Inside the loop, and where the clock says.
  expect(played.time).toBeGreaterThanOrEqual(0.1);
  expect(played.time).toBeLessThan(0.8);
  expect(Math.abs(played.time - (0.1 + (played.elapsed % 0.7)))).toBeLessThan(0.05);
});

test("playing follows the sound's clock and restarts at any time", async () => {
  await make("a_bar", {
    container: "wav",
    sound: { codec: "pcm-s16", seconds: 4, clicks: [1.2, 1.7] },
  });
  const doc = scene(stage([media("audio", "a_bar")]), {
    a_bar: { kind: "audio", duration: 4 },
  });
  const played = await page.evaluate((a) => window.media.play(a.doc as never, a.id, 1, 1), {
    doc,
    id,
  });
  expect(Math.abs((played.clicks[0] as number) - 0.2)).toBeLessThan(0.001);
  expect(Math.abs((played.clicks[1] as number) - 0.7)).toBeLessThan(0.001);
  expect(Math.abs(played.time - (1 + played.elapsed))).toBeLessThan(0.05);
  const real = await page.evaluate((a) => window.media.playReal(a.doc as never, a.id), {
    doc,
    id,
  });
  console.log(`real device: ${JSON.stringify(real)}`);
  expect(real.time).toBeGreaterThan(0.2);
  expect(real.time).toBeLessThan(0.9);
  expect(real.stopped).toBeGreaterThan(0.2);
  expect(real.missing).toEqual([]);
});

test("loud layers together are limited, not clipped", async () => {
  await make("a_tone", { container: "wav", sound: { codec: "pcm-s16", seconds: 2, tone: 200 } });
  const doc = scene(
    stage(
      [1, 2, 3].map(() => media("audio", "a_tone")),
      { duration: 2 },
    ),
    { a_tone: { kind: "audio", duration: 2 } },
  );
  const mix = await page.evaluate((a) => window.media.mix(a.doc as never, a.id), { doc, id });
  expect(mix.peak).toBeLessThanOrEqual(1);
  expect(mix.peak).toBeGreaterThan(0.98);
  // Turned down as a whole: still a sine, not a squared-off one.
  expect(mix.rms / mix.peak).toBeLessThan(0.75);
});

test("missing files are named, silent in a mix and refused by an export", async () => {
  await make("a_here", { container: "wav", sound: { codec: "pcm-s16", seconds: 1, tone: 300 } });
  const doc = scene(stage([media("audio", "a_gone"), media("video", "v_gone")], { duration: 1 }), {
    a_gone: { kind: "audio", duration: 1 },
    v_gone: { kind: "video", duration: 1 },
  });
  const mix = await page.evaluate((a) => window.media.mix(a.doc as never, a.id), { doc, id });
  expect(mix.missing).toEqual(["a_gone file"]);
  expect(mix.peak).toBe(0);
  const film = await page.evaluate((a) => window.media.film(a.doc as never, a.id, "mp4-h264"), {
    doc,
    id,
  });
  expect(film).toEqual({ error: expect.stringContaining("v_gone file") });
  const soundOnly = scene(stage([media("audio", "a_gone")], { duration: 1 }), {
    a_gone: { kind: "audio", duration: 1 },
  });
  const wav = await page.evaluate((a) => window.media.wav(a.doc as never, a.id), {
    doc: soundOnly,
    id,
  });
  expect(wav).toEqual({ error: expect.stringContaining("a_gone file") });
});

test("every kind of file is recognised from its bytes and measured", async () => {
  const sound = { codec: "opus" as const, seconds: 1.5, tone: 300 };
  const times = steady(25, 25);
  const cases: [string, FileSpec, Record<string, unknown>][] = [
    [
      "p_mp4",
      { container: "mp4", video: { codec: "avc", times }, sound: { ...sound, codec: "aac" } },
      { kind: "video", mime: "video/mp4", width: 320, height: 180, hasAudio: true },
    ],
    [
      "p_webm",
      { container: "webm", video: { codec: "vp9", times }, sound },
      { kind: "video", mime: "video/webm", hasAudio: true },
    ],
    [
      "p_mov",
      { container: "mov", video: { codec: "avc", times } },
      { kind: "video", mime: "video/quicktime", hasAudio: false },
    ],
    [
      "p_m4a",
      { container: "mp4", sound: { ...sound, codec: "aac" } },
      { kind: "audio", mime: "audio/mp4" },
    ],
    [
      "p_aac",
      { container: "adts", sound: { ...sound, codec: "aac" } },
      { kind: "audio", mime: "audio/aac" },
    ],
    ["p_ogg", { container: "ogg", sound }, { kind: "audio", mime: "audio/ogg" }],
    [
      "p_wav",
      { container: "wav", sound: { ...sound, codec: "pcm-s16" } },
      { kind: "audio", mime: "audio/wav" },
    ],
    ["p_weba", { container: "webm", sound }, { kind: "audio", mime: "audio/webm" }],
    [
      "p_flac",
      { container: "flac", sound: { ...sound, codec: "flac" } },
      { kind: "audio", mime: "audio/flac" },
    ],
  ];
  for (const [name, spec, want] of cases) {
    const made = await make(name, spec).catch((error: Error) => error.message.split("\n")[0]);
    if (typeof made === "string") {
      console.log(`${name}: this browser cannot make it (${made})`);
      continue;
    }
    const got = await page.evaluate((n) => window.media.probe(n), name);
    expect.soft(got, name).toMatchObject(want);
    if ("duration" in got) {
      const seconds = spec.video ? (spec.sound ? 1.5 : 1) : 1.5;
      expect.soft(Math.abs(got.duration - seconds), `${name} ${got.duration}`).toBeLessThan(0.1);
      if (got.kind === "video")
        expect.soft(Math.abs(got.fps - 25), `${name} fps`).toBeLessThan(0.1);
    }
  }
  await page.evaluate(() => {
    window.media.put("p_text", "not a film at all, just words that go on for a while");
    // Without sound, so that every browser can make the whole one.
    window.media.truncate("p_mov", "p_cut", 0.3);
  });
  const text = await page.evaluate(() => window.media.probe("p_text"));
  expect.soft(text).toHaveProperty("error");
  // A file cut short is refused, or is measured as no more than it still holds.
  const cut = await page.evaluate(() => window.media.probe("p_cut"));
  expect.soft("error" in cut || cut.duration < 0.9, JSON.stringify(cut)).toBe(true);
});

test("peaks of a file show where it is loud", async () => {
  await make("a_peaks", {
    container: "wav",
    sound: { codec: "pcm-s16", seconds: 6, clicks: [0.5, 3, 5.5] },
  });
  const doc = scene(stage([]), { a_peaks: { kind: "audio", duration: 6 } });
  const out = await page.evaluate((d) => window.media.peaks(d as never, "a_peaks"), doc as never);
  expect(out.buckets).toBe(1200);
  expect(out.loaded).toBe(1200);
  expect(out.calls).toBeGreaterThan(5);
  expect(out.loud).toEqual([0.5, 3, 5.5]);
});

/** What a video pixel means in RGB, from the standard's own luma weights. */
function toRgb(y: number, u: number, val: number, matrix: string, full: boolean) {
  const [kr, kb] = matrix === "bt709" ? [0.2126, 0.0722] : [0.299, 0.114];
  const luma = full ? y / 255 : (y - 16) / 219;
  const cb = (u - 128) / (full ? 255 : 224);
  const cr = (val - 128) / (full ? 255 : 224);
  const r = luma + 2 * (1 - kr) * cr;
  const b = luma + 2 * (1 - kb) * cb;
  const g = (luma - kr * r - kb * b) / (1 - kr - kb);
  return [r, g, b].map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255));
}

for (const matrix of ["bt709", "smpte170m"] as const) {
  for (const fullRange of [false, true]) {
    for (const [format, codec] of [
      ["mp4", "avc"],
      ["webm", "vp9"],
    ] as const) {
      test(`colour as tagged: ${format} ${matrix} ${fullRange ? "full" : "limited"}`, async () => {
        const name = `v_c_${format}_${matrix}_${fullRange}`;
        const [y, u, val] = [120, 90, 190];
        await make(name, {
          container: format,
          video: { codec, times: steady(30, 3), levels: { y, u, v: val, matrix, fullRange } },
        });
        const doc = scene(stage([media("video", name)]), {
          [name]: { kind: "video", duration: 0.1 },
        });
        const got = await page.evaluate(
          (a) => window.media.colours(a.doc as never, a.id, a.points),
          {
            doc,
            id,
            points: [[160, 90]] as [number, number][],
          },
        );
        const want = toRgb(y, u, val, matrix, fullRange);
        const seen = (got.colours[0] as number[]).map(Math.round);
        console.log(`${name}: expected ${want.join(" ")}, got ${seen.join(" ")}`);
        // Within what the codec and the browser's own conversion round away.
        want.forEach((c, i) => {
          expect(Math.abs((seen[i] as number) - c)).toBeLessThanOrEqual(6);
        });
      });
    }
  }
}

test("an export goes on after the graphics chip was reset", async () => {
  await make("v_reset", {
    container: "mp4",
    video: { codec: "avc", times: steady(30, 30) },
  });
  const comp = stage([media("video", "v_reset")], { fps: 30, duration: 0.4 });
  const doc = scene(comp, { v_reset: { kind: "video", duration: 1, fps: 30 } });
  const result = await page.evaluate((a) => window.media.interrupted(a.doc as never, a.id, 5), {
    doc,
    id,
  });
  expect(result).toEqual({ losses: 1, frames: 12, different: [] });
});

for (const change of [false, true]) {
  const then = change ? ", with another encoder" : "";
  test(`a video goes on after the browser's graphics process died${then}`, async ({ browser }) => {
    await make("v_crash", {
      container: "mp4",
      video: { codec: "avc", times: steady(30, 180) },
      // Not every browser can make AAC.
      sound: { codec: "opus", seconds: 6, clicks: [1, 5] },
    });
    const comp = stage([media("video", "v_crash")], { fps: 30, duration: 6 });
    const doc = scene(comp, { v_crash: { kind: "video", duration: 6, fps: 30, hasAudio: true } });
    const killer = await browser.newPage();
    const done = page.evaluate((a) => window.media.watched(a.doc as never, a.id, a.change), {
      doc,
      id,
      change,
    });
    // In the third group of two seconds, so two are finished and the rest is drawn again.
    await page.waitForFunction(() => window.media.progress >= 130, null, { polling: 5 });
    await killer.goto("chrome://gpucrash").catch(() => {});
    // Killed before the end, or this proves nothing.
    expect(await page.evaluate(() => window.media.progress)).toBeLessThan(180);
    const { numbers, times, back, encoders, sound, restarts, whole, boxes } = await done;
    await killer.close();
    expect(numbers).toEqual(Array.from({ length: 180 }, (_, n) => n));
    expect(times.filter((t, n) => Math.abs(t - n / 30) > 2e-3)).toEqual([]);
    // Another encoder cannot continue the file, so that one begins again.
    expect(back).toBe(change);
    if (change) expect(encoders).toBe(3);
    // The same file is begun again, and what the longer first film left in it is gone.
    expect(restarts).toBe(change ? 1 : 0);
    expect(whole, boxes.join(" ")).toBe(true);
    expect(boxes.slice(0, 2)).toEqual(["ftyp", "moov"]);
    expect(sound).toBeGreaterThan(5.9);
  });
}
