import type { LayerOf, Operation, Scene } from "@rune/document";
import type { Target } from "./context.ts";

/**
 * Presets of a 3D layer. They write ordinary keys, animators, lights and materials into its scene,
 * so everything they do can be changed afterwards in the inspector and the timeline.
 */

export const SCENE_KINDS = [
  "scene-in",
  "scene-loop",
  "scene-camera",
  "scene-set",
  "scene-finish",
] as const;
export type SceneKind = (typeof SCENE_KINDS)[number];

export const SCENE_KIND_LABELS: Record<SceneKind, string> = {
  "scene-in": "3D in",
  "scene-loop": "3D loop",
  "scene-camera": "Camera",
  "scene-set": "Lighting",
  "scene-finish": "Material",
};

export interface SceneTarget extends Target {
  layer: LayerOf<"scene">;
  scene: Scene;
  /** Picked objects; without any, everything that has a surface. */
  objects?: readonly string[];
}

export interface ScenePreset {
  id: string;
  name: string;
  kind: SceneKind;
  /** Seconds of the motion, of one cycle, or of the camera move in the preview. */
  duration: number;
  /** Only when the scene has text. */
  needs?: "text";
  /** What it does, or a sentence on why it cannot. */
  build(t: SceneTarget): Operation[] | string;
}
