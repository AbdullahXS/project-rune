import type { NodeSpec } from "@rune/document";
import type { Art, Ink } from "../art.ts";
import { partsFor, type Tools } from "../block-kit.ts";
import type { ColorName } from "../kit.ts";
import { leaves, petals, sunrise } from "./marks.ts";

const part = partsFor("logo");

const hexagon: Art = {
  name: "Hexagon",
  width: 200,
  height: 220,
  parts: [
    {
      d: "M92 6Q100 1 108 6L190 53Q198 58 198 67L198 153Q198 162 190 167L108 214Q100 219 92 214L10 167Q2 162 2 153L2 67Q2 58 10 53Z",
      fill: "accent",
    },
    {
      d: "M100 18L184 66L184 154L100 202L16 154L16 66Z",
      stroke: "onAccent",
      sw: 3,
    },
  ],
};

const medallion: Art = {
  name: "Medallion",
  width: 240,
  height: 240,
  parts: [
    { oval: [120, 120, 118, 118], fill: "text" },
    { oval: [120, 120, 108, 108], stroke: "bg", sw: 2 },
    { oval: [120, 120, 100, 100], stroke: "bg", sw: 5 },
    // A boat above the band, waves below it.
    { d: "M116 34L116 74L88 74Z", fill: "bg" },
    { d: "M124 28L124 74L154 74Z", fill: "bg" },
    { d: "M82 79L158 79Q152 89 142 89L98 89Q88 89 82 79Z", fill: "bg" },
    { d: "M78 170Q92 160 106 170Q120 180 134 170Q148 160 162 170", stroke: "bg", sw: 5 },
    { d: "M92 188Q106 178 120 188Q134 198 148 188", stroke: "bg", sw: 5 },
  ],
};

const lockup = (t: Tools, size: number, mark: Art, word: string, ink: ColorName = "text") =>
  t.row(
    "Lockup",
    size * 0.32,
    [t.vector(mark, size), t.strong(word, size * 0.72, ink, { lineHeight: 1 })],
    { justifyContent: "center" },
  );

const ground = (t: Tools, fill: ColorName, ink: ColorName & Ink, edge = false): NodeSpec =>
  t.box(
    `On ${fill}`,
    {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      ...t.pad(30, 10),
      backgroundColor: t.fill(fill),
      ...(edge && t.line()),
    },
    [lockup(t, 34, leaves(ink), "Fern", ink)],
  );

export const LOGO_PARTS = [
  part("Lockups", "logo-side", "Side lockup", [330, 88], "mark word horizontal brand", (t) =>
    t.root("Side lockup", 330, {}, [
      t.row("Lockup", 22, [
        t.vector(petals("accent", "text"), 88),
        t.strong("Sorrelby", 60, "text", { lineHeight: 1, letterSpacing: -0.02 }),
      ]),
    ]),
  ),
  part("Lockups", "logo-stacked", "Stacked lockup", [280, 210], "mark word centred brand", (t) =>
    t.root("Stacked lockup", 280, { alignItems: "center", gap: t.n(14) }, [
      t.vector(sunrise(), 110),
      t.strong("Daybreak", 48, "text", { lineHeight: 1, letterSpacing: -0.02 }),
      t.text("Stone-baked bread", 17, "muted"),
    ]),
  ),
  part("Lockups", "logo-badge", "Round badge", [240, 240], "medallion emblem stamp boat", (t) =>
    t.root("Round badge", 240, { position: "relative" }, [
      t.vector(medallion, "100%"),
      t.col(
        "Band",
        2,
        [
          t.strong("Harbour", 36, "bg", { lineHeight: 1 }),
          t.strong("Boat yard, since 1998", 13, "bg"),
        ],
        {
          position: "absolute",
          top: "39%",
          left: 0,
          width: "100%",
          height: "28%",
          alignItems: "center",
          justifyContent: "center",
        },
      ),
    ]),
  ),
  part("Lockups", "logo-monogram", "Monogram", [200, 220], "initials letters shape hexagon", (t) =>
    t.root("Monogram", 200, { position: "relative" }, [
      t.vector(hexagon, "100%"),
      t.box(
        "Initials",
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
        [t.strong("AH", 78, "onAccent", { lineHeight: 1, letterSpacing: -0.04 })],
      ),
    ]),
  ),
  part("Lockups", "logo-ruled", "Ruled wordmark", [300, 125], "word lines name type only", (t) =>
    t.root("Ruled wordmark", 300, { alignItems: "center", gap: t.n(14) }, [
      t.rule("text", 4),
      t.strong("Northfold", 56, "text", { lineHeight: 1, letterSpacing: -0.03 }),
      t.row("Line", 14, [
        t.text("Paper", 16),
        t.tile("Dot", 6, "accent", []),
        t.text("Print", 16),
        t.tile("Dot", 6, "accent", []),
        t.text("Binding", 16),
      ]),
      t.rule("text", 1),
    ]),
  ),
  part("Brand sheets", "logo-clear-space", "Clear space", [380, 190], "margin rules guide", (t) => {
    const side = (name: string) =>
      t.tile(name, 40, "surface", [t.text("x", 16, "muted")], { borderRadius: 0 });
    const edge = (name: string) =>
      t.row(name, 0, [side("Corner"), side("Corner")], { justifyContent: "space-between" });
    return t.root("Clear space", 380, { gap: 0, ...t.line("muted"), borderStyle: "dashed" }, [
      edge("Above"),
      t.box(
        "Logo area",
        {
          marginLeft: t.n(40),
          marginRight: t.n(40),
          ...t.pad(18, 8),
          ...t.line("accent"),
        },
        [lockup(t, 70, petals("accent", "text"), "Sorrelby")],
      ),
      edge("Below"),
    ]);
  }),
  part("Brand sheets", "logo-colours", "Colour row", [480, 124], "palette swatches brand", (t) =>
    t.root("Colour row", 480, {}, [
      t.grid(
        "Swatches",
        5,
        10,
        (
          [
            ["Main", "accent"],
            ["Ink", "text"],
            ["Quiet", "muted"],
            ["Panel", "surface"],
            ["Paper", "bg"],
          ] as const
        ).map(([label, ink]) =>
          t.col(label, 8, [
            t.box("Swatch", {
              height: t.n(96),
              borderRadius: t.n(8),
              backgroundColor: t.fill(ink),
              ...t.line(),
            }),
            t.strong(label, 14),
          ]),
        ),
      ),
    ]),
  ),
  part("Brand sheets", "logo-type", "Type sample", [440, 170], "font letters alphabet", (t) =>
    t.root("Type sample", 440, {}, [
      t.row("Sample", 26, [
        t.strong("Aa", 120, "text", { lineHeight: 1 }),
        t.col(
          "Letters",
          8,
          [
            t.strong("Headings stand tall", 24),
            t.text("Running text stays calm and easy to read.", 16, "muted"),
          ],
          { flexShrink: 1 },
        ),
      ]),
      t.rule(),
      t.text("abcdefghijklmnopqrstuvwxyz 0123456789", 18, "text", { overflowWrap: "anywhere" }),
    ]),
  ),
  part("Brand sheets", "logo-sizes", "Size row", [440, 120], "small tiny legible scale", (t) =>
    t.root("Size row", 440, {}, [
      t.row(
        "Sizes",
        20,
        (
          [
            ["Large", 88],
            ["Medium", 56],
            ["Small", 32],
            ["Tiny", 16],
          ] as const
        ).map(([label, size]) =>
          t.col(label, 12, [t.vector(sunrise("text"), size), t.text(label, 14, "muted")], {
            alignItems: "center",
          }),
        ),
        { justifyContent: "space-between", alignItems: "flex-end" },
      ),
    ]),
  ),
  part("Brand sheets", "logo-grounds", "Logo on grounds", [480, 96], "light dark reversed", (t) =>
    t.root("Logo on grounds", 480, {}, [
      t.grid("Grounds", 3, 0, [
        ground(t, "bg", "text", true),
        ground(t, "text", "bg"),
        ground(t, "accent", "onAccent"),
      ]),
    ]),
  ),
];
