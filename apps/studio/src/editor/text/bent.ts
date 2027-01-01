/** What a text on a curve was made of. Small, for direct import. */
import { type Recipe, RecipeSchema, type TokenRef, type VectorAsset } from "@rune/document";

export interface BentText {
  words: string;
  /** 0 is straight, 100 a circle read from outside, -100 one read from inside. */
  bend: number;
  /** Key of a font of the design. */
  font: string;
  size: number;
  weight: number;
  /** Between the letters, in pixels. */
  spacing: number;
  italic: boolean;
  /** `#rrggbb`, or a colour of the design. */
  colour: string | TokenRef;
}

const GENERATOR = "bent-text";
/** What a recipe can hold. */
export const MOST_WORDS = 200;

export const bentRecipe = ({ colour, ...settings }: BentText): Recipe => ({
  generator: GENERATOR,
  version: 1,
  seed: 0,
  settings,
  colors: [typeof colour === "string" ? colour : colour.token],
});

/** What a drawing was made of, or null when it is no bent text. */
export function bentOf({ recipe }: Pick<VectorAsset, "recipe">): BentText | null {
  const read = RecipeSchema.safeParse(recipe);
  if (!read.success || read.data.generator !== GENERATOR || read.data.version !== 1) return null;
  const { words, bend, font, size, weight, spacing, italic } = read.data.settings;
  const within = (v: unknown, least: number, most: number): v is number =>
    typeof v === "number" && v >= least && v <= most;
  if (typeof words !== "string" || typeof font !== "string" || typeof italic !== "boolean") {
    return null;
  }
  if (!within(bend, -100, 100) || !within(size, 6, 400)) return null;
  if (!within(weight, 100, 900) || !within(spacing, -400, 400)) return null;
  const [colour] = read.data.colors as [string];
  return {
    ...{ words, bend, font, size, weight, spacing, italic },
    colour: colour.startsWith("#") ? colour : { token: colour },
  };
}
