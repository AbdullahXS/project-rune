import type { Composition, Layer, RuneDocument } from "@rune/document";
import { frameAt } from "@rune/motion";
import type { Engine } from "../engine.ts";
import type { Box } from "../geometry.ts";

type Fonts = (
  key: string,
  face: { weight: number; italic: boolean; text: string },
) => Promise<{
  family: string;
}>;

/** A layer's own rectangle as it is laid out, without what moves it for the moment. */
export async function restingBox(
  engine: Pick<Engine, "contentBounds">,
  font: Fonts,
  doc: RuneDocument,
  comp: Composition,
  layer: Layer,
): Promise<Box> {
  const whole = { x: -comp.width / 2, y: -comp.height / 2, width: comp.width, height: comp.height };
  if (layer.type === "adjustment" || layer.type === "null") return whole;
  const { matte: _, parentId: __, ...own } = layer;
  const still = {
    ...own,
    hidden: false,
    solo: false,
    effects: [],
    masks: [],
    start: 0,
    end: comp.duration,
    ...(own.type === "text" && { props: { ...own.props, animators: undefined } }),
    ...(own.type === "shape" && { props: { ...own.props, repeat: undefined } }),
  } as Layer;
  const alone = { ...comp, layers: { [layer.id]: still }, layerOrder: [layer.id] };
  const at = Math.min(Math.max(0, (layer.start + layer.end) / 2), comp.duration - 1 / comp.fps);
  // Opacity 0 would leave the layer out of the frame.
  still.transform = { ...still.transform, opacity: { v: 1 } };
  const content = frameAt(doc, alone, at).layers[0]?.content;
  if (!content) return whole;
  let family: string | undefined;
  if (content.type === "text") {
    family = (await font(content.font, content)).family;
  }
  const box = engine.contentBounds(content, doc, family);
  return box.width >= 1 && box.height >= 1 ? box : whole;
}
