import type { Art, Ink, Part } from "../art.ts";
import { partsFor } from "../block-kit.ts";
import { LEAF, placed, SPARK } from "./geometry.ts";

const part = partsFor("illustration");

const drawing = (name: string, width: number, height: number, parts: Part[]): Art => ({
  name,
  width,
  height,
  parts,
});

const sun = drawing("Sun", 240, 240, [
  ...Array.from(
    { length: 12 },
    (_, i): Part => ({
      d: placed(i % 2 ? "M-9 -78L9 -78L0 -102Z" : "M-11 -78L11 -78L0 -116Z", 120, 120, i * 30),
      fill: "accent",
    }),
  ),
  { oval: [120, 120, 66, 66], fill: "pop" },
]);

const hills = drawing("Rolling hills", 480, 200, [
  {
    d: "M0 110C70 50 150 40 230 84C310 40 410 34 480 90L480 200L0 200Z",
    fill: "accent",
    opacity: 0.3,
  },
  {
    d: "M0 150C90 80 190 90 280 140C350 100 420 96 480 124L480 200L0 200Z",
    fill: "accent",
    opacity: 0.6,
  },
  { d: "M0 164C120 130 240 176 330 168C400 162 440 150 480 158L480 200L0 200Z", fill: "accent" },
  // Three trees along the front.
  ...[92, 124, 372].flatMap((x, i): Part[] => [
    { rect: [x - 2, 138, 4, 30], fill: "text" },
    { oval: [x, 130, i === 1 ? 11 : 15, i === 1 ? 14 : 20], fill: "text" },
  ]),
]);

const CLOUD =
  "M44 100C10 100 6 56 40 50C40 16 88 4 108 32C132 14 170 28 168 56C200 54 206 100 170 100Z";
const clouds = drawing("Clouds", 400, 180, [
  { d: placed(CLOUD, 176, 6, 0, 1.05), fill: "accent", opacity: 0.35 },
  { d: placed(CLOUD, 4, 50, 0, 1.2), fill: "accent" },
  { d: "M44 146Q56 132 76 138", stroke: "onAccent", sw: 5 },
]);

/** A stem with leaves in pairs, from the ground up. */
const stem = (x: number, height: number, pairs: number, ink: Ink, lean = 0): Part[] => {
  const top = 300 - height;
  return [
    { d: `M${x} 300Q${x} ${top + height / 2} ${x + lean} ${top + 30}`, stroke: "text", sw: 4 },
    { d: placed(LEAF, x + lean, top + 34, lean / 2, 1.1), fill: ink },
    ...Array.from({ length: pairs }, (_, i): Part[] => {
      const t = (i + 1) / (pairs + 1);
      // The point on the stem's curve at this height.
      const at = x + lean * t * t;
      const y = 300 - (height - 30) * t;
      return [
        { d: placed(LEAF, at, y, -58, 1.15), fill: ink },
        { d: placed(LEAF, at, y, 58, 1.15), fill: ink },
      ];
    }).flat(),
  ];
};
const stems = drawing("Leafy stems", 360, 300, [
  ...stem(60, 190, 3, "accent", -10),
  ...stem(140, 280, 5, "pop"),
  ...stem(222, 220, 4, "accent", 6),
  ...stem(304, 160, 2, "pop", 12),
]);

/** A row of crests from edge to edge; a shifted one begins half a wave earlier. */
const swell = (y: number, shifted: boolean, ink: Ink, opacity?: number): Part => {
  let d = shifted ? `M0 ${y - 26}C6 ${y - 8} 18 ${y} 40 ${y}` : `M0 ${y}`;
  for (let x = shifted ? 40 : 0; x + 80 <= 480; x += 80) {
    d += `C${x + 22} ${y} ${x + 36} ${y - 12} ${x + 40} ${y - 26}C${x + 46} ${y - 8} ${x + 58} ${y} ${x + 80} ${y}`;
  }
  if (shifted) d += `C462 ${y} 476 ${y - 12} 480 ${y - 26}`;
  return { d: `${d}L480 200L0 200Z`, fill: ink, ...(opacity && { opacity }) };
};
const sea = drawing("Sea waves", 480, 200, [
  swell(50, false, "accent", 0.3),
  swell(95, true, "accent", 0.6),
  swell(140, false, "accent"),
]);

const night = drawing("Moon and stars", 320, 240, [
  {
    d: "M150 40C96 46 56 88 60 138C64 190 112 224 162 214C190 208 210 192 220 172C168 188 118 160 112 112C108 82 124 54 150 40Z",
    fill: "pop",
  },
  ...(
    [
      [222, 84, 1.7],
      [282, 150, 0.9],
      [178, 136, 0.7],
      [282, 38, 0.8],
      [36, 52, 1],
      [200, 24, 0.5],
    ] as const
  ).map(([x, y, s]): Part => ({ d: placed(SPARK, x, y, 0, s), fill: "accent" })),
]);

const roundTree = (x: number, r: number, h: number, ink: Ink): Part[] => [
  { rect: [x - 5, 220 - h, 10, h], fill: "text" },
  { oval: [x, 220 - h, r, r * 1.15], fill: ink },
  {
    d: `M${x} ${220 - h + r * 0.7}L${x} ${220 - h - r * 0.3}M${x} ${220 - h + r * 0.3}L${x + r * 0.4} ${220 - h - r * 0.1}`,
    stroke: "text",
    sw: 4,
  },
];
const pine = (x: number, w: number, h: number): Part[] => [
  { rect: [x - 5, 200, 10, 20], fill: "text" },
  ...[0, 1, 2].map((i): Part => {
    const base = 206 - (i * h) / 4;
    const half = (w / 2) * (1 - i * 0.2);
    return { d: `M${x - half} ${base}L${x} ${base - h / 2}L${x + half} ${base}Z`, fill: "accent" };
  }),
];
const wood = drawing("Small wood", 420, 230, [
  ...pine(60, 84, 170),
  ...roundTree(140, 40, 110, "pop"),
  ...pine(220, 96, 196),
  ...roundTree(306, 48, 128, "accent"),
  ...pine(376, 68, 120),
  { rect: [0, 218, 420, 6, 3], fill: "text" },
]);

const windows = (x: number, y: number, columns: number, rows: number, ink: Ink): Part[] =>
  Array.from(
    { length: columns * rows },
    (_, i): Part => ({
      rect: [x + (i % columns) * 32, y + Math.floor(i / columns) * 44, 18, 28, 2],
      fill: ink,
    }),
  );
const street = drawing("Row of houses", 440, 260, [
  { d: "M10 250L10 90L62 40L114 90L114 250Z", fill: "accent" },
  ...windows(38, 104, 2, 2, "onAccent"),
  { rect: [50, 206, 26, 44, 2], fill: "onAccent" },
  {
    d: "M120 250L120 60L142 60L142 38L164 38L164 20L196 20L196 38L218 38L218 60L240 60L240 250Z",
    fill: "text",
  },
  ...windows(139, 78, 3, 3, "bg"),
  { d: "M166 250L166 226Q166 214 180 214Q194 214 194 226L194 250Z", fill: "bg" },
  { d: "M246 250L246 110L338 110L338 250Z", fill: "pop" },
  { d: "M240 112L262 66L322 66L344 112Z", fill: "text" },
  ...windows(267, 128, 2, 1, "bg"),
  { rect: [278, 192, 28, 58, 2], fill: "bg" },
  { d: "M350 250L350 76Q390 30 430 76L430 250Z", fill: "accent" },
  ...windows(365, 92, 2, 2, "onAccent"),
  { rect: [377, 202, 26, 48, 2], fill: "onAccent" },
  { rect: [0, 248, 440, 6, 3], fill: "text" },
]);

const shout = drawing("Comic burst", 320, 220, [
  {
    d: "M160 14L184 48L222 18L228 58L282 40L268 78L312 92L276 116L304 150L254 150L256 190L212 168L190 204L160 172L112 214L112 168L62 184L72 146L14 144L52 112L10 80L64 76L46 32L98 56L110 16L138 50Z",
    fill: "accent",
  },
]);

const wreath = drawing("Leaf wreath", 300, 300, [
  { oval: [150, 150, 112, 112], stroke: "text", sw: 3 },
  ...Array.from({ length: 24 }, (_, i): Part => {
    const angle = i * 15;
    const a = ((angle - 90) * Math.PI) / 180;
    return {
      d: placed(
        LEAF,
        150 + 112 * Math.cos(a),
        150 + 112 * Math.sin(a),
        angle + (i % 2 ? 48 : 132),
        0.95,
      ),
      fill: i % 6 === 5 ? "pop" : "accent",
    };
  }),
]);

const BIRD = "M-40 -14Q-18 -26 0 2Q18 -26 40 -14Q18 -12 0 14Q-18 -12 -40 -14Z";
const birds = drawing("Birds in flight", 320, 180, [
  { d: placed(BIRD, 96, 112, -8, 1.8), fill: "accent" },
  { d: placed(BIRD, 208, 62, -14, 1.1), fill: "text" },
  { d: placed(BIRD, 272, 118, 4, 0.8), fill: "text" },
  { d: placed(BIRD, 284, 32, -10, 0.55), fill: "accent" },
]);

const boat = drawing("Sailing boat", 300, 280, [
  { rect: [146, 24, 6, 180], fill: "text" },
  { d: "M140 40L140 186L44 186Q110 130 140 40Z", fill: "accent" },
  { d: "M158 56Q222 110 236 186L158 186Z", fill: "pop" },
  { d: "M152 20L190 32L152 42Z", fill: "text" },
  { d: "M40 200L262 200Q248 244 208 244L92 244Q56 244 40 200Z", fill: "text" },
  {
    d: "M10 256Q30 242 50 256Q70 270 90 256Q110 242 130 256Q150 270 170 256Q190 242 210 256Q230 270 250 256Q270 242 290 256",
    stroke: "accent",
    sw: 6,
  },
]);

const scene = (id: string, art: Art, width: number, height: number, keywords: string) =>
  part("Scenery", id, art.name, [width, height], `${keywords} drawing vector`, (t) =>
    t.root(art.name, width, {}, [t.vector(art, "100%")]),
  );

export const ILLUSTRATION_PARTS = [
  scene("illu-sun", sun, 240, 240, "rays summer weather"),
  scene("illu-hills", hills, 480, 200, "landscape field ground"),
  scene("illu-clouds", clouds, 400, 180, "sky weather"),
  scene("illu-stems", stems, 360, 300, "plants leaves garden"),
  scene("illu-sea", sea, 480, 200, "water ocean"),
  scene("illu-night", night, 320, 240, "sky sleep evening"),
  scene("illu-wood", wood, 420, 230, "trees forest pine"),
  scene("illu-street", street, 440, 260, "town buildings city"),
  scene("illu-birds", birds, 320, 180, "sky animals"),
  scene("illu-boat", boat, 300, 280, "sea ship sail"),
  part("Callouts", "illu-shout", "Comic burst", [320, 220], "speech bang bubble drawing", (t) =>
    t.root("Comic burst", 320, { position: "relative" }, [
      t.vector(shout, "100%"),
      t.box(
        "Word",
        {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
        },
        [t.strong("Wow!", 58, "onAccent", { lineHeight: 1, transform: { rotate: -6 } })],
      ),
    ]),
  ),
  part(
    "Frames",
    "illu-wreath",
    "Leaf wreath",
    [300, 300],
    "round border garland drawing",
    (t) =>
      t.root("Leaf wreath", 300, { position: "relative" }, [
        t.vector(wreath, "100%"),
        t.box(
          "Word",
          {
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
          },
          [t.strong("Hello", 44, "text", { lineHeight: 1 })],
        ),
      ]),
    ["logo", "print"],
  ),
];
