/** Pictures and icons inside sections. */
import type { NodeSpec, StyleProps } from "@rune/document";
import type { Art } from "../art.ts";
import { type Kit, styleSet } from "../kit.ts";
import type { PatternContext } from "../types.ts";

/** A drawing when the caller can store it, otherwise an empty picture frame with alt text. */
export function picture(
  k: Kit,
  ctx: PatternContext,
  alt: string,
  art: (() => Art) | undefined,
  opts: { ratio?: string; radius?: number; fill?: "surface" | "border"; style?: StyleProps } = {},
): NodeSpec {
  if (!art || !ctx.assets) return k.image(alt, opts);
  const drawing = art();
  return {
    type: "vector",
    name: drawing.name,
    a11y: { label: alt },
    props: { assetId: ctx.assets.art(drawing) },
    style: styleSet({
      base: {
        width: "100%",
        maxWidth: "100%",
        // Scenery reaches over its edge so that it can be cut to any shape.
        overflow: "hidden",
        aspectRatio: opts.ratio ?? `${drawing.width}/${drawing.height}`,
        ...opts.style,
      },
    }),
  };
}

export function glyph(k: Kit, ctx: PatternContext, name: string | undefined): NodeSpec {
  if (!name || !ctx.assets) return k.icon("surface");
  return {
    type: "icon",
    name: `Icon ${name}`,
    a11y: { decorative: true },
    props: { assetId: ctx.assets.icon(name) },
    style: styleSet({ base: { width: 40, height: 40, color: k.color("text") } }),
  };
}
