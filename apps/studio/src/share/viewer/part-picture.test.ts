import { expect, it } from "vitest";
import { cropAround } from "./PartPicture.tsx";

const page = { width: 1000, height: 1400 };

it("shows the part in the middle with what is around it", () => {
  const crop = cropAround({ x: 480, y: 700, width: 40, height: 20 }, page, 1.6);
  expect(crop.width / crop.height).toBeCloseTo(1.6);
  expect(crop.width).toBeGreaterThanOrEqual(350);
  expect(crop.x + crop.width / 2).toBeCloseTo(500);
  expect(crop.y + crop.height / 2).toBeCloseTo(710);
});

it("stays on the page at its edges", () => {
  const corner = cropAround({ x: 0, y: 0, width: 30, height: 30 }, page, 1.6);
  expect([corner.x, corner.y]).toEqual([0, 0]);
  const end = cropAround({ x: 970, y: 1370, width: 30, height: 30 }, page, 1.6);
  expect(end.x + end.width).toBeCloseTo(1000);
  expect(end.y + end.height).toBeCloseTo(1400);
});

it("holds a part that is as large as the page", () => {
  const all = cropAround({ x: 0, y: 0, width: 1000, height: 1400 }, page, 1.6);
  expect(all.height).toBeGreaterThanOrEqual(1400);
  expect(all.x).toBeLessThan(0);
});
