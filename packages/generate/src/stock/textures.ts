/** Ready-made textures: a generator, its settings and its colours. Nothing is stored as a file. */
import type { Settings } from "../types.ts";

export interface StockTexture {
  id: string;
  name: string;
  generator: string;
  seed: number;
  settings: Settings;
  colors: string[];
}

type Row = [name: string, colors: string, settings?: Settings];

const SETS: Record<string, Row[]> = {
  mesh: [
    ["Sunrise", "FF9A8B FF6A88 FF99AC FCD29F"],
    ["Aurora", "0B1D3A 00C9A7 845EC2 2C73D2", { warp: 60 }],
    ["Candy", "FDCBF1 A1C4FD C2E9FB FBC2EB", { soft: 90 }],
    ["Lagoon", "004E64 00A5CF 9FFFCB 25A18E"],
    ["Ultraviolet", "12002B 7B2FF7 F107A3 2D00F7", { points: 6 }],
    ["Orchard", "F9F871 8CE69B 00B8A9 FF9671"],
    ["Graphite", "101014 3A3D47 70757F 23252C", { points: 7 }],
    ["Sorbet", "FFE5D9 FFCAD4 F4ACB7 D8E2DC", { soft: 100 }],
    ["Ember", "1A0500 C81D25 FF7B00 3D0C02", { warp: 75 }],
    ["Glacier", "EAF4FB 9CC9E8 5B8DB8 FFFFFF"],
  ],
  noise: [
    ["Fine static", "1C1C1F F2F2F2", { style: "static", scale: 64 }],
    ["Soft noise", "BFC0C6 E9E9EE", { scale: 6, contrast: 20 }],
    ["Ink wash", "0E1116 46536B C9D1E0", { scale: 4, octaves: 6 }],
    ["Rust", "2B1509 8C3B12 D9833B", { scale: 8, octaves: 7, contrast: 70 }],
    ["Lightning", "05060F 2B3A8F E6F0FF", { style: "ridged", scale: 5, contrast: 85 }],
    ["Moss", "1C2A14 4F6B2F A7B86A", { scale: 16, octaves: 5 }],
    ["Sandstorm", "B08F66 E2C9A0 F4E7CD", { scale: 3, octaves: 7 }],
    ["Pixel grain", "202028 6D6D7A", { style: "static", scale: 24 }],
    ["Smoke", "0B0B0D 77777F DADAE0", { scale: 3, octaves: 6, contrast: 55 }],
  ],
  marble: [
    ["Carrara", "F1EFEA C7C6C2 6E6D6A"],
    ["Nero", "17171A 2A2A30 C9C5BA", { sharp: 70 }],
    ["Verde", "1E4436 2F6B52 D5E2D2"],
    ["Rosa", "F1D3CC DCA59A 7C4A45"],
    ["Sodalite", "1B2D5B 3D5A99 E3E7F2", { veins: 5 }],
    ["Calacatta", "F7F5F0 D9C9A5 8A6D3B", { veins: 2, twist: 70 }],
    ["Onyx", "2B1D12 8A5A2B F0D9A8", { veins: 6 }],
    ["Grigio", "9B9B9D 7A7A7E E4E4E6"],
    ["Lapis", "0A1747 16307A D4AF37", { sharp: 80, veins: 4 }],
  ],
  paper: [
    ["Cotton", "F6F2E9 D8CFBB"],
    ["Bright white", "FBFBF9 DADAD4", { tooth: 30, mottle: 10 }],
    ["Kraft", "B8915F 7D5B35", { fibre: 75 }],
    ["Newsprint", "DCD9CF A8A498", { tooth: 70 }],
    ["Parchment", "EBDDB8 BE9E66", { mottle: 80 }],
    ["Black card", "17171A 2E2E33", { tooth: 45 }],
    ["Blush stock", "F4DCD6 D9A99E"],
    ["Sage stock", "D6DFCB A2B08F"],
    ["Handmade", "EFE8DA 9C8F72", { fibre: 100, tooth: 80 }],
  ],
  fabric: [
    ["Linen", "D9CFBA C2B69C", { threads: 160 }],
    ["Denim", "24446B 8FA9C9", { weave: "twill", threads: 140 }],
    ["Canvas", "CFC4AA B7AB8E", { weave: "basket", threads: 80 }],
    ["Charcoal wool", "26262B 45454D", { weave: "twill" }],
    ["Red cloth", "8E1F2F A8323F"],
    ["Olive drill", "55603A 77825A", { weave: "twill", threads: 180 }],
    ["Chambray", "5B82A8 E3ECF4", { threads: 190 }],
    ["Burlap", "A98A5C 7E6238", { threads: 44, depth: 90 }],
    ["Silk", "B9A7D9 C9BCE6", { threads: 236, depth: 20 }],
  ],
  wood: [
    ["Oak", "C89B6D 8A5A36 5A3620"],
    ["Walnut", "6E4A32 45291A 24130A", { wander: 65 }],
    ["Pine", "E8C89A CB9D64 9C6B35", { rings: 8 }],
    ["Ash floor", "D9C9AC B29E7C 867252", { planks: 6 }],
    ["Cherry", "B4623C 8A3D22 551F11"],
    ["Ebony", "2E2622 1A1412 0A0706", { rings: 24 }],
    ["Whitewash", "E9E4DA CFC8BA AFA694", { planks: 5 }],
    ["Teak deck", "B07C47 87592C 4F3118", { planks: 9 }],
    ["Driftwood", "A9A39A 7F786E 565048", { wander: 80 }],
  ],
  concrete: [
    ["Cast", "A9A8A4 74726E"],
    ["Polished", "BDBDBA 9C9C98", { pits: 5, rough: 12 }],
    ["Rough", "8F8C86 5E5B55", { rough: 90, pits: 70 }],
    ["Dark screed", "3C3D40 25262A"],
    ["Terracotta render", "B9694A 8D4630"],
    ["White plaster", "ECEAE4 D2CFC6", { rough: 30 }],
    ["Sandstone", "D2B48C A9875A", { patches: 75 }],
    ["Asphalt", "3A3A3C 1C1C1E", { rough: 100, pits: 20 }],
    ["Blue limewash", "7C93A6 556C80", { patches: 90, pits: 0 }],
  ],
  clouds: [
    ["Fair sky", "4A90D9 FFFFFF"],
    ["Overcast", "8C98A6 D7DCE2", { cover: 75 }],
    ["Evening", "3B2C63 F3A06B", { cover: 50 }],
    ["Storm", "1F2630 6D7886", { cover: 65, scale: 5 }],
    ["Peach haze", "F6B59B FFF1E2", { soft: 90 }],
    ["Night", "070B1F 2F3B6B", { cover: 40 }],
    ["Wisps", "6FB1E8 F4FAFF", { cover: 22, scale: 7 }],
    ["Fog", "B9C0C4 EEF0F1", { soft: 100 }],
    ["Nebula", "120724 C2469A", { cover: 45, scale: 3 }],
  ],
  bokeh: [
    ["City night", "0D1020 FFB347 FF5E8A 6EC6FF"],
    ["Fairy lights", "160E05 FFD27F FFEFC2 FF9F43", { lights: 90, size: 4 }],
    ["Pool", "03303A 7FF2E0 C2FFF4 3AB7FF"],
    ["Confetti glow", "101010 F94144 F9C74F 90BE6D", { lights: 70 }],
    ["Winter", "101B33 DCEBFF 9DBBFF FFFFFF", { soft: 80 }],
    ["Garden", "0D1F12 C7F464 4ECDC4 FFE66D"],
    ["Rose party", "2A0A1E FF77A9 FFC1D6 C77DFF"],
    ["Large and soft", "14121F F4A261 E76F51 2A9D8F", { size: 22, lights: 14, soft: 90 }],
    ["Pin lights", "050505 FFFFFF FFF3B0 B8E1FF", { size: 3, lights: 120, soft: 8 }],
  ],
  "light-leak": [
    ["Film burn", "0B0705 FF5A1F FFC24B D7265D"],
    ["Cool flare", "05080F 2D7DFF 7FE7FF B388FF"],
    ["Golden hour", "1A1008 FFB000 FFDD80 FF7A00", { reach: 75 }],
    ["Prism", "0A0A0A FF004D 00E5FF FFE600", { leaks: 5 }],
    ["Soft pink", "1C1016 FF8FB1 FFD1DC C86DD7"],
    ["Teal and amber", "04100F 00B3A4 FFA630 0C7C9C"],
    ["One corner", "080604 FF7B29 FFD08A FF3D00", { leaks: 1, reach: 90 }],
    ["Red dusk", "120306 D00000 FF6D00 9D0208"],
    ["Pale wash", "D9D4CC FFF1D6 FFFFFF FFE0E9", { reach: 80 }],
  ],
  foil: [
    ["Gold", "8C6D2C F6E3A1 B88A2E FFF7CF"],
    ["Silver", "6F747C E9ECF1 A2A8B1 FFFFFF"],
    ["Rose gold", "9C5B50 F6CFC4 C98678 FFE9E2"],
    ["Copper", "6E3418 E99A6C A8562D FFD2B0"],
    ["Holographic", "A0E9FF FFC6FF CAFFBF FDFFB6", { sweep: 3 }],
    ["Emerald", "0B4D3B 74D3AE 1B7F5F D6FFEE"],
    ["Sapphire", "0E2A73 7FA8FF 2451B8 E1EBFF"],
    ["Gunmetal", "24272C 7C838E 3F444C AEB5BF", { shine: 85 }],
    ["Crumpled gold", "7A5A1E EFD37A A67C25 FFF3B8", { crinkle: 16, shine: 90 }],
  ],
};

export const STOCK_TEXTURES: readonly StockTexture[] = Object.entries(SETS).flatMap(
  ([generator, rows], g) =>
    rows.map(([name, colors, settings = {}], i) => ({
      id: `${generator}-${i + 1}`,
      name,
      generator,
      seed: 100 * (g + 1) + i,
      settings,
      colors: colors.split(" ").map((c) => `#${c}`),
    })),
);
