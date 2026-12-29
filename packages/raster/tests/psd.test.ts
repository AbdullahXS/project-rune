import { writePsd as write } from "ag-psd";
import { describe, expect, it } from "vitest";
import { AdjustSchema, Editor, LayerReader, neutral, Refusal } from "../src/index.ts";
import { openPsd, readPsd, writePsd } from "../src/psd.ts";
import { fromPsd, toPsd } from "../src/psd-adjust.ts";
import { adobeRgb, one, p3Profile, pictureOf } from "./helpers.ts";

const scene = (x: number, y: number) => [(x * 3) % 256, (y * 5) % 256, 90, x < 40 ? 255 : 128];

function layered() {
  const e = new Editor(pictureOf(300, 200, scene));
  e.addLayer("Paint");
  e.selectShape("rectangle", { x: 20, y: 30, width: 100, height: 80 }, { how: "replace" });
  e.fill("#c03020");
  e.setLayer(e.active, { blend: "add", opacity: 0.6 }, "Blend");
  e.addAdjust({ type: "levels", ...levels() });
  e.selectNone();
  const levelsId = e.active;
  e.addLayer("Hidden");
  e.fill("#00ff00");
  e.setLayer(e.active, { visible: false }, "Hide");
  e.choose(levelsId);
  e.group([levelsId]);
  return e;
}
const levels = () => {
  const { type: _, ...rest } = neutral("levels") as Extract<
    ReturnType<typeof neutral>,
    { type: "levels" }
  >;
  return { ...rest, rgb: { ...rest.rgb, inBlack: 51 / 255, gamma: 1.5 } };
};

describe("Photoshop files", () => {
  it("keep layers, groups, masks, blend modes, opacity and adjustments", () => {
    const e = layered();
    const { bytes, notes } = writePsd(e.picture, e.reader);
    expect(notes).toEqual([]);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe("8BPS");
    const back = readPsd(bytes);
    const named = Object.fromEntries(Object.values(back.picture.layers).map((l) => [l.name, l]));
    expect(named["Paint 1"]).toMatchObject({ blend: "add", kind: "pixels", visible: true });
    expect(named["Paint 1"]?.opacity).toBeCloseTo(0.6, 2);
    expect(named["Hidden 1"]?.visible).toBe(false);
    expect(named["Group 1"]).toMatchObject({ kind: "group", blend: "pass-through" });
    expect(named.Levels).toMatchObject({ kind: "adjust", mask: { on: true } });
    // The whole picture looks the same, pixel for pixel but for rounding of the opacity.
    const again = new LayerReader(() => back.picture);
    const a = e.render({ x: 0, y: 0, width: 300, height: 200 }, 0);
    const b = new Editor(back.picture).render({ x: 0, y: 0, width: 300, height: 200 }, 0);
    let most = 0;
    for (let i = 0; i < a.length; i++) {
      most = Math.max(most, Math.abs((a[i] as number) - (b[i] as number)));
    }
    expect(most).toBeLessThanOrEqual(1);
    expect(again.bytes).toBe(0);
  });

  it("keep the colours of their profile", () => {
    const e = new Editor(pictureOf(20, 20, () => [250, 40, 30]));
    const first = (o: { picture: typeof e.picture }) =>
      [...new Editor(o.picture).render(one(3, 3), 0)].slice(0, 3);
    const wide = writePsd(e.picture, e.reader, undefined, p3Profile()).bytes;
    expect(openPsd(wide)).toMatchObject({ space: "display-p3", notes: [] });
    expect(first(openPsd(wide))).toEqual([250, 40, 30]);
    // A red that sRGB has not becomes its strongest red.
    expect(first(readPsd(wide))[0]).toBe(255);
    const adobe = writePsd(e.picture, e.reader, undefined, adobeRgb()).bytes;
    expect(openPsd(adobe).notes).toEqual(["Colours of Adobe RGB (1998) became Display P3."]);
    // Without a profile it is sRGB, and stays so on a page of sRGB.
    const plain = writePsd(e.picture, e.reader).bytes;
    expect(openPsd(plain)).toMatchObject({ space: "srgb", notes: [] });
    expect(first(readPsd(plain, "display-p3"))).toEqual([230, 65, 48]);
  });

  it("say what was simplified", () => {
    const px = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(200) };
    const file = write({
      width: 4,
      height: 4,
      imageData: px,
      children: [
        {
          name: "Words",
          imageData: px,
          left: 0,
          top: 0,
          vectorFill: { type: "color", color: { r: 1, g: 2, b: 3 } },
        },
        {
          name: "Warm",
          adjustment: { type: "photo filter", density: 20, color: { r: 1, g: 2, b: 3 } },
        },
      ],
    });
    const { notes, picture, changes, kept } = readPsd(new Uint8Array(file));
    // Told apart, and each points at the layer that is there; a layer left out has none.
    expect(changes.map((c) => [c.kind, c.layerIds.map((id) => picture.layers[id]?.name)])).toEqual([
      ["changed", ["Words"]],
      ["dropped", []],
    ]);
    expect(kept).toContain("1 picture layer");
    expect(notes).toContain("Shapes became pixels: Words.");
    expect(notes).toContain("Left out, there is nothing like it here: Warm.");
    expect(Object.values(picture.layers).map((l) => l.name)).toEqual(["Words"]);
    expect([...new Editor(picture).render(one(1, 1), 0)]).toEqual([200, 200, 200, 200]);
  });

  it("are refused when they are damaged, no Photoshop file, or too large", () => {
    const bytes = writePsd(layered().picture, layered().reader).bytes;
    expect(() => readPsd(bytes.slice(0, 400))).toThrow(Refusal);
    expect(() => readPsd(new Uint8Array(100))).toThrow("not a Photoshop file");
    const huge = bytes.slice();
    new DataView(huge.buffer).setUint32(18, 300_000);
    expect(() => readPsd(huge)).toThrow("16384");
  });

  it("hold every adjustment they have a word for", () => {
    const types = [
      "levels",
      "curves",
      "brightness",
      "exposure",
      "hue",
      "vibrance",
      "colour-balance",
      "mono",
      "gradient-map",
      "mixer",
      "selective",
      "posterise",
      "invert",
    ] as const;
    for (const type of types) {
      const there = toPsd(neutral(type));
      const back = there && fromPsd(there);
      expect(AdjustSchema.safeParse(back).success, type).toBe(true);
      expect(back, type).toEqual(neutral(type));
    }
    // White balance has no word of its own and becomes curves.
    expect(toPsd({ type: "balance", temperature: 0.5, tint: 0 })?.type).toBe("curves");
  });
});
