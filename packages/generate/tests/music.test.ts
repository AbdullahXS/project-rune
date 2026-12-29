/** Music made here: the same seed gives the same sound, exactly as long as asked, and never clips. */
import { describe, expect, it } from "vitest";
import {
  MUSIC,
  MUSIC_RATE,
  type MusicRequest,
  musicRequest,
  musicScore,
  OFFERED_PIECES,
  OFFERED_PLACES,
  PIECES,
  PLACES,
  placeRequest,
  playMusic,
  playPlace,
} from "../src/music/index.ts";
import { chord, voicing } from "../src/music/theory.ts";

const file = (request: Partial<MusicRequest>) => {
  const run = playMusic(request);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
};
const samples = (wav: Uint8Array<ArrayBuffer>) => new Int16Array(wav.buffer, 44);
const loudness = (v: Int16Array, from: number, to: number) => {
  let sum = 0;
  const a = Math.round(from * MUSIC_RATE) * 2;
  const b = Math.min(v.length, Math.round(to * MUSIC_RATE) * 2);
  for (let i = a; i < b; i++) sum += ((v[i] as number) / 32768) ** 2;
  return 10 * Math.log10(sum / (b - a) + 1e-12);
};

describe("music", () => {
  it("offers at least ten characters that share neither players nor pulse", () => {
    expect(MUSIC.length).toBeGreaterThanOrEqual(10);
    const bands = MUSIC.map((c) => [...new Set(c.players.map((p) => p.voice))].sort().join());
    expect(new Set(bands).size).toBe(MUSIC.length);
    expect(new Set(MUSIC.map((c) => c.tempo.join())).size).toBe(MUSIC.length);
    expect(new Set(MUSIC.map((c) => c.name)).size).toBe(MUSIC.length);
  });

  describe.each(MUSIC.map((c) => [c.id, c] as const))("%s", (id) => {
    const wav = file({ character: id, seconds: 14.37, seed: 5 });
    const v = samples(wav);

    it("is exactly as long as asked", () => {
      expect(v.length / 2).toBe(Math.round(14.37 * MUSIC_RATE));
      expect(new DataView(wav.buffer).getUint32(40, true)).toBe(v.length * 2);
    });
    it("does not clip, begins and ends in silence and has no gap", () => {
      let top = 0;
      let mean = 0;
      for (const x of v) {
        top = Math.max(top, Math.abs(x));
        mean += x;
      }
      expect(top / 32767).toBeLessThanOrEqual(0.9);
      expect(top / 32767).toBeGreaterThan(0.2);
      expect(Math.abs(mean / v.length)).toBeLessThan(40);
      expect(Math.abs(v[0] as number)).toBe(0);
      expect(Math.abs(v[v.length - 1] as number)).toBe(0);
      for (let t = 0; t < 12; t += 2) expect(loudness(v, t, t + 2), `${t} s`).toBeGreaterThan(-48);
      const all = loudness(v, 0, 14.3);
      expect(all).toBeGreaterThan(-30);
      expect(all).toBeLessThan(-9);
    });
    it("sounds the same with the same seed and different with another", () => {
      const again = samples(file({ character: id, seconds: 14.37, seed: 5 }));
      expect(again.every((x, i) => x === v[i])).toBe(true);
      const plain = (seed: number) =>
        musicScore({ character: id, seconds: 60, seed })
          .notes.map((n) => `${n.at.toFixed(2)} ${n.voice} ${n.note}`)
          .join();
      expect(plain(5)).toBe(plain(5));
      expect(plain(5)).not.toBe(plain(6));
    });
    it("fits every length, with the last chord before the end", () => {
      for (const seconds of [2, 3.2, 6, 11, 15, 30, 61.5, 180, 600]) {
        const s = musicScore({ character: id, seconds, seed: 2 });
        expect(s.end).toBeLessThan(seconds);
        expect(seconds - s.end).toBeLessThanOrEqual(6.01);
        expect(s.notes.length).toBeGreaterThan(0);
        expect(s.notes[0]?.at, `${seconds} s`).toBeLessThan(0.7);
        expect(s.notes.some((n) => Math.abs(n.at - s.end) < 0.1)).toBe(true);
        for (const n of s.notes) {
          expect(n.at).toBeGreaterThanOrEqual(0);
          expect(n.at + n.hold).toBeLessThanOrEqual(seconds + 1e-6);
          expect(n.note).toBeLessThan(110);
        }
        if (seconds < 11) continue;
        // The length changes the tempo a little, not the character.
        const [slow, fast] = MUSIC.find((c) => c.id === id)?.tempo ?? [0, 0];
        expect(s.tempo).toBeGreaterThan(slow * 0.93);
        expect(s.tempo).toBeLessThan(fast * 1.07);
      }
    });
    it("begins small, grows and has its high point near the end", () => {
      const s = musicScore({ character: id, seconds: 90, seed: 4 });
      expect(s.parts[0]).toEqual({ part: "intro", at: 0 });
      expect(s.parts.at(-1)?.part).toBe("peak");
      const players = (from: number, to: number) =>
        new Set(s.notes.filter((n) => n.at >= from && n.at < to).map((n) => `${n.voice}${n.gain}`))
          .size;
      const second = s.parts[1]?.at ?? 0;
      const peak = s.parts.at(-1)?.at ?? 0;
      expect(players(peak, s.end - 0.2)).toBeGreaterThan(players(0.2, second - 0.2));
    });
  });

  it("puts what is stored in order", () => {
    expect(
      musicRequest({ character: "nobody", seconds: 9999, seed: -4, pace: Number.NaN }),
    ).toEqual({ character: MUSIC[0]?.id, seconds: 600, seed: 0, pace: 0, fullness: 1 });
  });

  it("moves chords by small steps", () => {
    const line = ["C", "Am", "F", "G7", "Em7", "Dm9", "Bb/D"].map((c) => chord(c));
    let last: number[] | undefined;
    for (const c of line) {
      const next = voicing(c, 55, 4, last);
      expect(next).toHaveLength(4);
      if (last)
        expect(next.reduce((sum, n, i) => sum + Math.abs(n - (last?.[i] ?? n)), 0)).toBeLessThan(
          13,
        );
      last = next;
    }
  });
});

describe("the sound of places", () => {
  it("offers at least ten", () => {
    expect(PLACES.length).toBeGreaterThanOrEqual(10);
    expect(new Set(PLACES.map((p) => p.id)).size).toBe(PLACES.length);
    expect(placeRequest({ place: "?", seconds: -1 })).toEqual({
      place: PLACES[0]?.id,
      seconds: 2,
      seed: 1,
      loop: false,
    });
  });
  it.each(PLACES.map((p) => [p.id]))("%s goes round without a seam", (id) => {
    const run = (loop: boolean, seed = 3) => {
      const steps = playPlace({ place: id, seconds: 6, seed, loop });
      for (;;) {
        const step = steps.next();
        if (step.done) return samples(step.value);
      }
    };
    const v = run(true);
    expect(v.length / 2).toBe(6 * MUSIC_RATE);
    expect(run(true).every((x, i) => x === v[i])).toBe(true);
    expect(run(true, 4).some((x, i) => x !== v[i])).toBe(true);
    let top = 0;
    let step = 0;
    for (let i = 2; i < v.length; i++) {
      top = Math.max(top, Math.abs(v[i] as number));
      step = Math.max(step, Math.abs((v[i] as number) - (v[i - 2] as number)));
    }
    expect(top / 32767).toBeLessThan(0.9);
    // From the last moment to the first it is no further than between any other two.
    expect(Math.abs((v[0] as number) - (v[v.length - 2] as number))).toBeLessThanOrEqual(step);
    expect(Math.abs(loudness(v, 0, 1) - loudness(v, 5, 6))).toBeLessThan(16);
    expect(loudness(v, 0, 6)).toBeGreaterThan(-32);
    // Once, it comes and goes.
    const once = run(false);
    expect(once[0]).toBe(0);
    expect(Math.abs(once[once.length - 1] as number)).toBeLessThan(40);
  });
});

it("offers only pieces and places that exist", () => {
  for (const id of OFFERED_PIECES)
    expect(
      PIECES.some((p) => p.id === id),
      id,
    ).toBe(true);
  for (const id of OFFERED_PLACES)
    expect(
      PLACES.some((p) => p.id === id),
      id,
    ).toBe(true);
});
