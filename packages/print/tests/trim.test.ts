/** A PDF holds no pixel that its page does not show. */
import { describe, expect, it } from "vitest";
import { type Item, rect, trimPictures } from "../src/index.ts";

/** Every pixel says where it lies: red is the column, green the row. */
const raster = (width: number, height: number) => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set([x, y, 0, 255], (y * width + x) * 4);
  }
  return { width, height, data };
};
const image = (x: number, y: number, width: number, height: number): Item => ({
  type: "image",
  image: { raster: raster(100, 50) },
  x,
  y,
  width,
  height,
});
const page = { x0: 0, y0: 0, x1: 200, y1: 200 };
const only = (items: Item[]): Extract<Item, { type: "image" }> => {
  const [item] = items;
  if (item?.type === "group") return only(item.items);
  return item as Extract<Item, { type: "image" }>;
};

describe("pictures", () => {
  it("stay whole, and the same object, when all of them is seen", () => {
    const whole = image(10, 10, 100, 50);
    expect(trimPictures([whole], page)[0]).toBe(whole);
  });

  it("lose what hangs over the page, and do not move", () => {
    const cut = only(trimPictures([image(150, 10, 100, 50)], page));
    expect(cut).toMatchObject({ x: 150, y: 10, width: 50, height: 50 });
    expect(cut.image.raster).toMatchObject({ width: 50, height: 50 });
    expect([...cut.image.raster.data.subarray(0, 4)]).toEqual([0, 0, 0, 255]);
  });

  it("lose what a frame hides, also inside moved and enlarged groups", () => {
    const cut = only(
      trimPictures(
        [
          {
            type: "group",
            matrix: [2, 0, 0, 2, 20, 0],
            clip: { path: rect(30, 10, 40, 20) },
            items: [image(0, 0, 100, 50)],
          },
        ],
        page,
      ),
    );
    expect(cut).toMatchObject({ x: 30, y: 10, width: 40, height: 20 });
    expect([...cut.image.raster.data.subarray(0, 2)]).toEqual([30, 10]);
  });

  it("are left out when nothing of them is seen", () => {
    expect(trimPictures([image(300, 0, 100, 50)], page)).toEqual([]);
  });

  it("keep enough when they are turned", () => {
    const turned = trimPictures(
      [{ type: "group", matrix: [0, 1, -1, 0, 50, 0], items: [image(0, 0, 100, 50)] }],
      page,
    );
    expect(only(turned).image.raster).toMatchObject({ width: 100, height: 50 });
  });
});
