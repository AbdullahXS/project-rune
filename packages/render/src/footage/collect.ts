/** Pure walking of evaluated frames: which footage they need, and at what moment. */
import type { Frame, FrameContent, FrameLayer, Steady } from "@rune/motion";

export interface VideoUse {
  assetId: string;
  /** Seconds inside the file. */
  time: number;
  /** The same moment stabilised differently is another picture. */
  steady?: Pick<Steady, "key"> | undefined;
}

export const useKey = ({ assetId, time, steady }: VideoUse) =>
  `${assetId}@${time.toFixed(6)}${steady ? `~${steady.key}` : ""}`;

/** The compositions a scene shows on its surfaces. */
const surfaceFrames = ({ scene }: Extract<FrameContent, { type: "scene" }>): Frame[] =>
  Object.values(scene.materials).flatMap((m) =>
    Object.values(m.maps).flatMap((map) => (map.source.kind === "comp" ? [map.source.frame] : [])),
  );

/** Everything a frame shows: mattes, nested compositions and the pictures on surfaces included. */
function walk(layers: readonly FrameLayer[], see: (content: FrameContent) => void) {
  const visit = (layer: FrameLayer) => {
    const { content } = layer;
    see(content);
    if (content.type === "comp") content.frame.layers.forEach(visit);
    else if (content.type === "scene")
      surfaceFrames(content).forEach((f) => {
        f.layers.forEach(visit);
      });
    else if (content.type === "particles" && content.from) visit(content.from.layer);
    else if (content.type === "transition") {
      if (content.from) visit(content.from);
      if (content.to) visit(content.to);
    }
    if (layer.matte) visit(layer.matte.layer);
  };
  layers.forEach(visit);
}

/** Every moment of footage a frame shows, each once. */
export function videoUses(layers: readonly FrameLayer[]): VideoUse[] {
  const found = new Map<string, VideoUse>();
  walk(layers, (content) => {
    if (content.type !== "video") return;
    const { assetId, time, steady } = content;
    found.set(useKey(content), { assetId, time, steady });
  });
  return [...found.values()];
}

export function hasScene(layers: readonly FrameLayer[]): boolean {
  let found = false;
  walk(layers, (content) => {
    found ||= content.type === "scene";
  });
  return found;
}

function held(middle: FrameContent, at: FrameContent): FrameContent {
  if (middle.type === "video" && at.type === "video") return middle;
  if (middle.type === "transition" && at.type === "transition") {
    return {
      ...at,
      from: at.from && holdFootage(middle.from ?? undefined, at.from),
      to: at.to && holdFootage(middle.to ?? undefined, at.to),
    };
  }
  if (middle.type !== "comp" || at.type !== "comp") return at;
  const layers = new Map(middle.frame.layers.map((l) => [l.id, l]));
  return {
    type: "comp",
    frame: {
      ...at.frame,
      layers: at.frame.layers.map((l) => holdFootage(layers.get(l.id), l)),
    },
  };
}

/**
 * A motion blur sample with the footage of the shutter's middle: a camera's frame is one picture,
 * however its layer moves while the shutter is open.
 */
export function holdFootage(middle: FrameLayer | undefined, at: FrameLayer): FrameLayer {
  if (!middle) return at;
  const content = held(middle.content, at.content);
  const matte =
    at.matte && middle.matte
      ? { ...at.matte, layer: holdFootage(middle.matte.layer, at.matte.layer) }
      : at.matte;
  return content === at.content && matte === at.matte ? at : { ...at, content, matte };
}
