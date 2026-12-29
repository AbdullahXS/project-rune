import { expect, it } from "vitest";
import { around, drawnAt, meet, partShown } from "./visible.ts";

const picture = { width: 800, height: 400 };
const box = { width: 200, height: 200 };

it("knows where a picture is drawn", () => {
  expect(drawnAt(box, picture, "cover", "50% 50%")).toEqual({
    x: -100,
    y: 0,
    width: 400,
    height: 200,
  });
  expect(drawnAt(box, picture, "cover", "0% 0%")).toMatchObject({ x: 0, y: 0 });
  expect(drawnAt(box, picture, "contain", "50% 50%")).toEqual({
    x: 0,
    y: 50,
    width: 200,
    height: 100,
  });
  expect(drawnAt(box, picture, "fill", "50% 50%")).toMatchObject(box);
  expect(drawnAt(box, picture, "150% auto", "0% 0%")).toEqual({
    x: 0,
    y: 0,
    width: 300,
    height: 150,
  });
  expect(drawnAt(box, picture, "calc(1px + 2%) auto", "0% 0%")).toBeNull();
});

it("finds the part that is seen, never less", () => {
  const drawn = drawnAt(box, picture, "cover", "50% 50%")!;
  const seen = meet(drawn, { x: 0, y: 0, ...box })!;
  expect(partShown(drawn, seen, picture)).toEqual({ x: 200, y: 0, width: 400, height: 400 });
  expect(meet({ x: 0, y: 0, ...box }, { x: 300, y: 0, ...box })).toBeNull();
  expect(around({ x: 0, y: 0, width: 1, height: 1 }, { x: 9, y: 4, width: 1, height: 1 })).toEqual({
    x: 0,
    y: 0,
    width: 10,
    height: 5,
  });
});
