/** Parts of films, ready to place: over the picture of a video, in a motion piece, in a 3D scene. */

import type { LayerPart } from "./part-kit.ts";
import { MOTION_PARTS } from "./parts-motion.ts";
import { SCENE_PARTS } from "./parts-scene.ts";
import { VIDEO_PARTS } from "./parts-video.ts";

export { type LayerPart, placeLayers, placeObjects, type ScenePart, themeOf } from "./part-kit.ts";
export const LAYER_PARTS: readonly LayerPart[] = [...VIDEO_PARTS, ...MOTION_PARTS];
export { SCENE_PARTS };
export const partsFor = (kind: "video" | "motion" | "three-d") =>
  [...LAYER_PARTS, ...SCENE_PARTS].filter((p) => p.suits.includes(kind));
