/** Style properties and their values in the words the panel uses. */
import { isTokenRef, type StyleKey } from "@rune/document";
import { tokenName } from "./tokens-list.ts";

const NAMES: Partial<Record<StyleKey, string>> = {
  backgroundColor: "Fill",
  backgroundGradient: "Gradient",
  backgroundAsset: "Background image",
  backgroundLayers: "Fills",
  hiddenEffects: "Hidden effects",
  borderColor: "Stroke colour",
  borderStyle: "Stroke style",
  borderWidth: "Stroke width",
  borderRadius: "Corners",
  boxShadow: "Shadow",
  color: "Text colour",
  flexDirection: "Direction",
  flexWrap: "Wrap",
  flowAround: "Wrap text",
  fontFamily: "Font",
  fontWeight: "Weight",
  gridTemplateColumns: "Columns",
  gridTemplateRows: "Rows",
  gridColumns: "Columns",
  mixBlendMode: "Blend mode",
  pin: "Resizing",
  textStyle: "Text style",
  transform: "Transform",
};

export function propLabel(key: StyleKey): string {
  const known = NAMES[key];
  if (known) return known;
  const words = key
    .replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`)
    .replace("color", "colour")
    .replace("border", "stroke");
  return words[0]!.toUpperCase() + words.slice(1);
}

/** A value short enough for one line; lists and objects are named, not spelled out. */
export function valueText(value: unknown): string {
  if (value === undefined) return "None";
  if (isTokenRef(value)) return tokenName(value) ?? "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (Array.isArray(value)) return value.length === 1 ? "Custom" : `${value.length} layers`;
  const entries = Object.entries(value as object).filter(([, v]) => typeof v !== "object");
  return entries.length === 1 ? `${entries[0]![0]} ${entries[0]![1]}` : "Custom";
}
