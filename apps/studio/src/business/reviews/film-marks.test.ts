import { expect, it, vi } from "vitest";
import { type FilmComment, marksOf } from "./film-marks.ts";

const said = (id: string, start_ms: number, end_ms: number | null = null): FilmComment => ({
  id,
  orgId: "o",
  reviewId: "r",
  round: 1,
  author: "Cleo",
  body: id,
  when: "2026-12-29T00:00:00Z",
  start_ms,
  end_ms,
});

it("gives comments at one moment one mark that opens all of them", () => {
  const open = vi.fn();
  const [late, both] = [said("late", 4000), [said("a", 1000), said("b", 1040, 2000)]];
  const marks = marksOf([late, ...both], open);
  expect(marks.map((m) => [m.start, m.end, m.label])).toEqual([
    [1, 2, "2 comments at 0:01"],
    [4, undefined, "Cleo at 0:04: late"],
  ]);
  marks[0]?.open?.();
  expect(open).toHaveBeenCalledWith(both);
});
