/** Words between Photoshop's text layers and those kept here. The pixels of the file stay. */
import type { LayerTextData } from "ag-psd";
import { hexToRgb } from "./adjust.ts";
import { psdColour } from "./file-colour.ts";
import type { PixelLayer } from "./model.ts";
import { type LayerSource, type Matrix, moved, TextSpecSchema, wholeMatrix } from "./source.ts";

/** Photoshop counts from the base line of the first line; here the text begins at its top. */
const RISE = 0.8;
const finite = (list: readonly unknown[] | undefined): list is number[] =>
  Boolean(list && list.length >= 6 && list.every((v) => Number.isFinite(v)));

/** `family` is still the name of the font in the file. */
export function textFromPsd(
  t: LayerTextData,
  colour: (hex: string) => string,
  layer: PixelLayer,
): LayerSource | null {
  if (t.orientation === "vertical" || t.textOnPath) return null;
  const style = { ...t.style, ...t.styleRuns?.[0]?.style };
  const paragraph = { ...t.paragraphStyle, ...t.paragraphStyleRuns?.[0]?.style };
  const size = style.fontSize ?? 12;
  const found = psdColour(style.fillColor)?.slice(0, 7);
  const leading = style.autoLeading !== false || !style.leading ? 1.2 : style.leading / size;
  const box = t.boxBounds;
  const isBox = t.shapeType === "box" && box && box.length >= 4;
  const width = isBox ? (box[2] as number) - (box[0] as number) : null;
  const side = paragraph.justification ?? "left";
  const spec = TextSpecSchema.safeParse({
    text: t.text.replaceAll("\u0003", "\n").replace(/\r\n?/g, "\n"),
    family: style.font?.name ?? "Arial",
    weight: style.fauxBold ? 700 : 400,
    italic: Boolean(style.fauxItalic),
    size,
    color: colour((found ?? "#000000").toLowerCase()),
    align: side.includes("right") ? "right" : side.includes("center") ? "centre" : "left",
    leading: Math.min(5, Math.max(0.5, leading)),
    spacing: style.tracking ?? 0,
    width: width && width >= 1 ? width : null,
  });
  if (!spec.success) return null;
  const given = finite(t.transform) ? t.transform : [1, 0, 0, 1, 0, 0];
  const [a, b, c, d] = given as unknown as Matrix;
  // From the base line up to where the first line begins, along the turned text.
  const ox = isBox ? (box[0] as number) : 0;
  const oy = isBox ? (box[1] as number) : -size * (RISE + (spec.data.leading - 1) / 2);
  const matrix: Matrix = [
    a,
    b,
    c,
    d,
    (given[4] as number) + a * ox + c * oy,
    (given[5] as number) + b * ox + d * oy,
  ];
  return {
    kind: "text",
    text: spec.data,
    matrix: moved(matrix, -layer.x, -layer.y),
    drawn: layer.surface,
  };
}

const STYLES: Record<number, string> = {
  100: "Thin",
  200: "ExtraLight",
  300: "Light",
  400: "Regular",
  500: "Medium",
  600: "SemiBold",
  700: "Bold",
  800: "ExtraBold",
  900: "Black",
};

export function textToPsd(
  s: Extract<LayerSource, { kind: "text" }>,
  layer: PixelLayer,
  colour: (hex: string) => string,
): LayerTextData {
  const { text } = s;
  const [a, b, c, d, e, f] = wholeMatrix(layer, s);
  const [r, g, bl] = hexToRgb(colour(text.color)).map((v) => Math.round(v * 255)) as [
    number,
    number,
    number,
  ];
  const down = text.width === null ? text.size * (RISE + (text.leading - 1) / 2) : 0;
  const weight = STYLES[Math.round(text.weight / 100) * 100] ?? "Regular";
  const lines = text.text.split("\n").length;
  return {
    text: text.text,
    transform: [a, b, c, d, e + c * down, f + d * down],
    antiAlias: "smooth",
    ...(text.width !== null && {
      shapeType: "box" as const,
      boxBounds: [0, 0, text.width, Math.ceil(text.size * text.leading * (lines + 1))],
    }),
    style: {
      font: { name: `${text.family.replaceAll(" ", "")}-${weight}${text.italic ? "Italic" : ""}` },
      fontSize: text.size,
      autoLeading: false,
      leading: text.leading * text.size,
      tracking: Math.round(text.spacing),
      fillColor: { r, g, b: bl },
    },
    paragraphStyle: {
      justification: text.align === "centre" ? "center" : (text.align as "left" | "right"),
    },
  };
}
