import { afterEach, expect, it, vi } from "vitest";

/** Fresh each time: what a browser can write is asked once and kept. */
const load = async () => {
  vi.resetModules();
  return import("./web-canvas.ts");
};
afterEach(() => vi.restoreAllMocks());

const writes = (...types: string[]) =>
  vi
    .spyOn(HTMLCanvasElement.prototype, "toDataURL")
    .mockImplementation((type = "image/png") =>
      types.includes(type) ? `data:${type};base64,` : "data:image/png;base64,",
    );

/** A canvas that writes only these types and answers with a PNG for others, as browsers do. */
function canvas(types: string[], alpha: number) {
  const data = new Uint8ClampedArray(16).fill(alpha);
  return {
    width: 2,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data }) }),
    convertToBlob: async ({ type = "image/png" }: ImageEncodeOptions = {}) =>
      new Blob(["x"], { type: types.includes(type) ? type : "image/png" }),
  } as unknown as OffscreenCanvas;
}

it("offers a format only where the browser really writes it, and asks once", async () => {
  const asked = writes("image/webp");
  const { canWrite } = await load();
  expect(canWrite("image/webp")).toBe(true);
  expect(canWrite("image/avif")).toBe(false);
  canWrite("image/webp");
  expect(asked).toHaveBeenCalledTimes(2);
});

it("says no where a canvas gives nothing at all", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(null as unknown as string);
  const { canWrite } = await load();
  expect(canWrite("image/webp")).toBe(false);
});

it("packs as WebP, else as JPEG, and as PNG only when something is see-through", async () => {
  const { pack } = await load();
  const all = ["image/webp", "image/jpeg"];
  const type = async (types: string[], alpha: number, wanted = "image/webp") =>
    (await pack(canvas(types, alpha), wanted, 0.9)).type;
  expect(await type(all, 255)).toBe("image/webp");
  expect(await type(["image/jpeg"], 255)).toBe("image/jpeg");
  expect(await type(["image/jpeg"], 254)).toBe("image/png");
  expect(await type(["image/jpeg"], 0, "image/jpeg")).toBe("image/jpeg");
});

it("puts a canvas of the page where there is no OffscreenCanvas, and leaves a real one", async () => {
  const { standInForOffscreenCanvas } = await load();
  const scope = {} as typeof globalThis;
  standInForOffscreenCanvas(scope);
  const made = new scope.OffscreenCanvas(30, 20);
  expect([made.width, made.height]).toEqual([30, 20]);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, type) =>
    done(new Blob(["x"], { type: type ?? "image/png" })),
  );
  expect((await made.convertToBlob({ type: "image/jpeg" })).type).toBe("image/jpeg");
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(null));
  await expect(made.convertToBlob()).rejects.toThrow("could not be written");

  class Real {}
  const other = { OffscreenCanvas: Real } as unknown as typeof globalThis;
  standInForOffscreenCanvas(other);
  expect(other.OffscreenCanvas).toBe(Real);
});
