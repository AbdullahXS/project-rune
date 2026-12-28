import { describe, expect, it } from "vitest";
import { attention, warp } from "../src/speech/align.ts";
import { cuesOf, type Word } from "../src/speech/cues.ts";
import { looping, placed } from "../src/speech/hear.ts";
import { BANDS, FRAMES, mel, RATE } from "../src/speech/mel.ts";
import { END, languageToken, Tokens } from "../src/speech/tokens.ts";
import { back, batches, spansOf } from "../src/speech/voice.ts";

const say = (text: string, start = 0, each = 0.3): Word[] =>
  text
    .split(" ")
    .map((w, i) => ({ text: ` ${w}`, start: start + i * each, end: start + (i + 1) * each }));

describe("subtitles", () => {
  it("break between sentences and keep both lines short", () => {
    const cues = cuesOf(
      say(
        "The old harbour was quiet that morning. Nobody had seen the boats leave, and nobody asked where they had gone. We waited.",
      ),
    );
    expect(cues.map((c) => c.text)).toEqual([
      "The old harbour was quiet that morning.",
      "Nobody had seen the boats leave,\nand nobody asked where they had gone.",
      "We waited.",
    ]);
  });

  it("never have a line that is too long, whatever is said", () => {
    const letters = "incomprehensibilities";
    let seed = 3;
    const next = (most: number) => {
      seed = (seed * 16807) % 2147483647;
      return seed % most;
    };
    for (let run = 0; run < 40; run++) {
      const text = Array.from(
        { length: 60 },
        () => letters.slice(0, 1 + next(14)) + (next(9) ? "" : "."),
      ).join(" ");
      const cues = cuesOf(say(text));
      expect(cues.map((c) => c.text.replace("\n", " ")).join(" ")).toBe(text);
      for (const c of cues) {
        const lines = c.text.split("\n");
        expect(lines.length).toBeLessThanOrEqual(2);
        for (const line of lines) expect(line.length).toBeLessThanOrEqual(42);
      }
    }
  });

  it("never overlap, stay long enough to read, and follow long pauses", () => {
    const words = [
      ...say("Yes.", 1),
      ...say("No.", 1.5),
      ...say("I said it would rain", 9),
      ...say("tomorrow", 14),
    ];
    const cues = cuesOf(words);
    for (const [i, c] of cues.entries()) {
      expect(c.end).toBeGreaterThan(c.start);
      if (cues[i + 1]) expect(c.end).toBeLessThanOrEqual(cues[i + 1]?.start as number);
    }
    expect(cues.at(-1)).toEqual({ start: 14, end: 15, text: "tomorrow" });
    expect(cues.find((c) => c.text.startsWith("I said"))?.end).toBeLessThan(12);
  });

  it("count Chinese and Japanese characters as two, and break without spaces", () => {
    const text = "今日はとても良い天気ですね、だから私たちは一緒に公園まで歩いて行きましょう。";
    const cues = cuesOf(
      [...text].map((c, i) => ({ text: c, start: i * 0.15, end: (i + 1) * 0.15 })),
    );
    expect(
      cues
        .map((c) => c.text)
        .join("")
        .replaceAll("\n", ""),
    ).toBe(text);
    for (const c of cues)
      for (const line of c.text.split("\n")) expect([...line].length).toBeLessThanOrEqual(21);
  });

  it("cope with nothing", () => expect(cuesOf([])).toEqual([]));
});

describe("where somebody speaks", () => {
  const chunk = 512 / RATE;
  const voice = (spans: [number, number][], length: number) =>
    Float32Array.from({ length: Math.ceil(length / chunk) }, (_, i) =>
      spans.some(([a, b]) => i * chunk >= a && i * chunk < b) ? 0.9 : 0.05,
    );
  it("ignores clicks and short breaths, and leaves room at both ends", () => {
    const spans = spansOf(
      voice(
        [
          [1, 2],
          [2.15, 3],
          [5, 5.05],
          [7, 8],
        ],
        10,
      ),
      10,
    );
    expect(spans).toHaveLength(2);
    expect(spans[0]?.start).toBeGreaterThan(0.8);
    expect(spans[0]?.start).toBeLessThan(1);
    expect(spans[0]?.end).toBeGreaterThan(3);
    expect(spans[1]?.end).toBeLessThan(8.3);
  });

  it("puts short speech together, splits long speech, and finds the way back", () => {
    const samples = new Float32Array(RATE * 100).fill(0.1);
    // The quietest moment of a speech without pauses.
    samples.fill(0, 64 * RATE, Math.round(64.06 * RATE));
    const all = batches(samples, [
      { start: 2, end: 4 },
      { start: 20, end: 25 },
      { start: 40, end: 90 },
    ]);
    expect(all.length).toBeLessThanOrEqual(3);
    for (const b of all) expect(b.samples.length).toBeLessThanOrEqual(28 * RATE + 1);
    const first = all[0]?.parts as { at: number; start: number; end: number }[];
    expect(back(first, 1)).toBeCloseTo(3);
    expect(back(first, 2.25 + 1)).toBeCloseTo(21);
    const covered = all.flatMap((b) => b.parts).reduce((n, p) => n + p.end - p.start, 0);
    expect(covered).toBeCloseTo(57);
    expect(all.flatMap((b) => b.parts).some((p) => Math.abs(p.end - 64.03) < 0.05)).toBe(true);
  });

  it("puts a word that seems to span a pause into the part where most of it is", () => {
    const parts = [
      { at: 0, start: 10, end: 12 },
      { at: 2.25, start: 30, end: 33 },
    ];
    expect(placed(parts, 1.5, 2.4)).toEqual({ start: 11.5, end: 12 });
    expect(placed(parts, 1.9, 3)).toEqual({ start: 30, end: 30.75 });
  });
});

describe("the model's ears and pen", () => {
  it("hears a tone in the right band and silence as silence", () => {
    const tone = Float32Array.from({ length: RATE }, (_, i) =>
      Math.sin((2 * Math.PI * 1000 * i) / RATE),
    );
    const out = mel(tone);
    expect(out).toHaveLength(BANDS * FRAMES);
    let best = 0;
    for (let b = 0; b < BANDS; b++)
      if ((out[b * FRAMES + 50] as number) > (out[best * FRAMES + 50] as number)) best = b;
    // 1 kHz is mel 15 of 45.2; the 80 bands are spread evenly over them.
    expect(Math.abs(best - (15 / 45.245) * 81 + 1)).toBeLessThanOrEqual(1);
    expect(out[best * FRAMES + 2000]).toBeCloseTo((out[best * FRAMES + 50] as number) - 2, 5);
  });

  it("writes bytes spread over tokens as one character, and joins punctuation", () => {
    const tokens = new Tokens({ ĠH: 1, i: 2, "!": 3, Ġ: 4, ðŁĳ: 5, ĭ: 6, Ġyou: 7 });
    expect(tokens.text([1, 2, 3, 4, 5, 6])).toBe(" Hi! 👋");
    expect(tokens.words([1, 2, 3, 7], true)).toEqual([
      { text: " Hi!", from: 0, to: 3 },
      { text: " you", from: 3, to: 4 },
    ]);
    expect(languageToken("en")).toBe(50259);
    expect(languageToken("su")).toBe(50357);
    expect(languageToken("xx")).toBeUndefined();
    expect(END).toBe(50257);
  });

  it("follows the model's attention through time", () => {
    const starts = [0, 12, 30, 41, 70];
    const rows = starts.map((s, r) => [
      Float32Array.from({ length: 90 }, (_, c) =>
        c >= s && c < (starts[r + 1] ?? 90) ? 0.5 : 0.01,
      ),
    ]);
    const begins = warp(attention(rows, 90), 5, 90);
    for (const [i, s] of starts.entries())
      expect(Math.abs((begins[i] as number) - s)).toBeLessThanOrEqual(2);
  });

  it("notices when the model repeats itself", () => {
    expect(looping([1, 2, 3, 4, 5, 6, 7, 8])).toBe(false);
    expect(looping([9, 5, 6, 7, 8, 5, 6, 7, 8, 5, 6, 7, 8])).toBe(true);
    expect(looping(new Array(8).fill(3))).toBe(true);
    expect(looping([1, 1, 1, 1])).toBe(false);
  });
});
