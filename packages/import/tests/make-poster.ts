/**
 * Writes `apps/studio/e2e/files/import/poster.psd`, a small layered file as Photoshop saves them:
 *   node packages/import/tests/make-poster.ts
 * The same numbers drawn by a browser are `poster.html` beside it, to compare by eye.
 */
import { writeFileSync } from "node:fs";
import { writePsdUint8Array } from "ag-psd";

const [W, H] = [640, 400];
type Colour = [number, number, number, number?];
const picture = (width: number, height: number, at: (x: number, y: number) => Colour) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = at(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return { width, height, data };
};
const layer = (name: string, x: number, y: number, imageData: ReturnType<typeof picture>) => ({
  name,
  left: x,
  top: y,
  right: x + imageData.width,
  bottom: y + imageData.height,
  imageData,
});
const mix = (a: Colour, b: Colour, t: number): Colour => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const rectangle = (x: number, y: number, w: number, h: number) => ({
  open: false,
  operation: "combine" as const,
  fillRule: "even-odd" as const,
  knots: [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ].map(([a = 0, b = 0]) => ({ linked: true, points: [a, b, a, b, a, b] })),
});

const sky = picture(W, H, (_x, y) => mix([31, 78, 95], [122, 168, 168], y / H));
const sun = picture(160, 160, () => [240, 170, 90]);
const circle = {
  left: 440,
  top: 60,
  right: 600,
  bottom: 220,
  defaultColor: 0,
  imageData: picture(160, 160, (x, y) => {
    const v = Math.max(0, Math.min(1, 80.5 - Math.hypot(x - 79.5, y - 79.5))) * 255;
    return [v, v, v];
  }),
};

writeFileSync(
  new URL("../../../apps/studio/e2e/files/import/poster.psd", import.meta.url),
  writePsdUint8Array(
    {
      width: W,
      height: H,
      imageData: sky,
      imageResources: {
        resolutionInfo: {
          horizontalResolution: 72,
          horizontalResolutionUnit: "PPI",
          widthUnit: "Inches",
          verticalResolution: 72,
          verticalResolutionUnit: "PPI",
          heightUnit: "Inches",
        },
      },
      children: [
        layer("Sky", 0, 0, sky),
        { ...layer("Sun", 440, 60, sun), mask: circle },
        {
          name: "Card",
          opened: true,
          blendMode: "pass through",
          children: [
            {
              ...layer(
                "Panel",
                40,
                220,
                picture(360, 140, () => [250, 245, 239]),
              ),
              vectorFill: { type: "color", color: { r: 250, g: 245, b: 239 } },
              vectorMask: { paths: [rectangle(40, 220, 360, 140)] },
              effects: {
                dropShadow: [
                  {
                    enabled: true,
                    color: { r: 0, g: 0, b: 0 },
                    opacity: 0.4,
                    angle: 90,
                    distance: { value: 6, units: "Pixels" },
                    size: { value: 12, units: "Pixels" },
                  },
                ],
              },
            },
            {
              name: "Date",
              text: {
                text: "Saturday, nine to one",
                transform: [1, 0, 0, 1, 64, 320],
                style: {
                  font: { name: "ArialMT" },
                  fontSize: 22,
                  fillColor: { r: 180, g: 80, b: 40 },
                },
              },
            },
            {
              name: "Stamp",
              text: {
                text: "Market day",
                transform: [1, 0, 0, 1, 64, 278],
                style: {
                  font: { name: "Georgia-Bold" },
                  fontSize: 40,
                  fillColor: { r: 31, g: 78, b: 95 },
                },
              },
            },
          ],
        },
        {
          ...layer(
            "Shade",
            0,
            0,
            picture(W, 80, () => [120, 120, 160]),
          ),
          blendMode: "multiply",
          opacity: 0.5,
        },
      ],
    },
    { invalidateTextLayers: true, noBackground: true },
  ),
);
