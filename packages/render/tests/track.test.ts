import { describe, expect, it } from "vitest";
import { canFollow, type Grey, Tracker } from "../src/track/track.ts";
import { compare, draw, flow, judge, SHOTS, type Shot } from "./track-scenes.ts";

const RADIUS = 12;
const ours = (shot: Shot) => {
  const { x, y } = shot.path(0);
  const tracker = Tracker.at(draw(shot, 0), x, y, { radius: RADIUS, patience: 40 });
  if (!tracker) throw new Error("nothing to follow");
  return (grey: Grey) => tracker.next(grey) ?? { x: -100, y: -100 };
};

describe("point tracking", () => {
  it("holds hard shots better than following the light or comparing pieces", () => {
    const rows = SHOTS.map((shot) => {
      const first = draw(shot, 0);
      const { x, y } = shot.path(0);
      const row = {
        ours: judge(shot, ours(shot)),
        flow: judge(shot, flow(first, x, y, RADIUS)),
        compare: judge(shot, compare(first, x, y, RADIUS)),
      };
      const say = ({ error, lost }: { error: number; lost: number }) =>
        `${error.toFixed(2)} px, ${Math.round(lost * 100)}% lost`;
      console.log(
        `${shot.name}: ours ${say(row.ours)}; Lucas–Kanade ${say(row.flow)}; correlation ${say(row.compare)}`,
      );
      return { shot, ...row };
    });
    for (const { shot, ours: own, flow: a, compare: b } of rows) {
      expect(own.lost, shot.name).toBe(0);
      expect(own.error, shot.name).toBeLessThan(0.35);
      expect(own.error, shot.name).toBeLessThanOrEqual(Math.min(a.error, b.error) + 0.02);
    }
  }, 120_000);

  it("tells size and turn", () => {
    const shot = SHOTS.find((s) => s.name.startsWith("turning")) as Shot;
    const { x, y } = shot.path(0);
    const tracker = Tracker.at(draw(shot, 0), x, y, { radius: RADIUS });
    let last = null;
    for (let f = 1; f < shot.frames; f++) last = tracker?.next(draw(shot, f)) ?? null;
    const truth = shot.path(shot.frames - 1);
    expect(last?.scale).toBeCloseTo(truth.scale, 1);
    expect(Math.abs((last?.rotation ?? 0) - (truth.turn * 180) / Math.PI)).toBeLessThan(2);
  }, 60_000);

  it("says when the point is out of sight, and gives up after a while", () => {
    const post = SHOTS.at(-1) as Shot;
    const { x, y } = post.path(0);
    const tracker = Tracker.at(draw(post, 0), x, y, { radius: RADIUS, patience: 40 });
    const seen = Array.from({ length: 60 }, (_, f) => tracker?.next(draw(post, f + 1))?.seen);
    expect(seen.slice(0, 20)).not.toContain(false);
    expect(seen).toContain(false);
    expect(seen.at(-1)).toBe(true);

    const gone: Shot = { ...post, cover: (f) => (f > 5 ? [0, 400] : null) };
    const other = Tracker.at(draw(gone, 0), x, y, { radius: RADIUS, patience: 6 });
    let frames = 0;
    while (frames < 60 && other?.next(draw(gone, frames + 1))) frames++;
    expect(frames).toBeGreaterThanOrEqual(11);
    expect(frames).toBeLessThan(20);
  }, 60_000);

  it("refuses a plain place, and one outside does no harm", () => {
    const plain: Grey = { data: new Float32Array(64 * 64).fill(0.5), width: 64, height: 64 };
    expect(canFollow(plain, 32, 32, 8)).toBe(false);
    expect(Tracker.at(plain, 32, 32)).toBeNull();
    const shot = SHOTS[0] as Shot;
    const edge = Tracker.at(draw(shot, 0), 2, 2, { radius: 8 });
    expect(() => edge?.next(draw(shot, 1))).not.toThrow();
  });
});
