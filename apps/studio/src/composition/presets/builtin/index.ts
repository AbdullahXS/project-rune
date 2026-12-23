import type { ScenePreset } from "../scene-types.ts";
import type { Recipe } from "../types.ts";

export { MATTER as MATTER_PRESETS } from "./matter.ts";

import { LAYER_IN, LAYER_OUT } from "./layer.ts";
import { LOOKS } from "./look.ts";
import { LOOPS } from "./loop.ts";
import { SCENE_LOOKS } from "./scene-look.ts";
import { SCENE_MOTION } from "./scene-motion.ts";
import { SHAPE_PRESETS } from "./shape.ts";
import { TEXT_IN, TEXT_OUT } from "./text.ts";

export const BUILTIN_PRESETS: readonly Recipe[] = [
  ...TEXT_IN,
  ...TEXT_OUT,
  ...LAYER_IN,
  ...LAYER_OUT,
  ...LOOPS,
  ...LOOKS,
  ...SHAPE_PRESETS,
];

export const SCENE_PRESETS: readonly ScenePreset[] = [...SCENE_MOTION, ...SCENE_LOOKS];
