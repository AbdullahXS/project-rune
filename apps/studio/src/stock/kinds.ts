/** The kinds of material the Find panel offers, built in and online. */
export const STOCK_KINDS = [
  { id: "pictures", label: "Pictures" },
  { id: "films", label: "Footage" },
  { id: "illustrations", label: "Illustrations" },
  { id: "icons", label: "Icons" },
  { id: "textures", label: "Textures" },
  { id: "gradients", label: "Gradients" },
  { id: "shapes", label: "Shapes" },
  { id: "music", label: "Music" },
  { id: "sounds", label: "Sounds" },
  { id: "looks", label: "Colour looks" },
  { id: "scene", label: "3D light and models" },
  { id: "fonts", label: "Fonts" },
] as const;
export type StockKind = (typeof STOCK_KINDS)[number]["id"];
