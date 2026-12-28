import type { RuneDocument, Vec3 } from "@rune/document";
import { resolveColor } from "@rune/motion";
import type { LayerGuides } from "@rune/render";
import type { ViewState } from "../view-store.ts";
import { activeScene } from "./active.ts";
import { family } from "./measure.ts";
import { flatAxis, orbitIn } from "./orbit.ts";

/** What the stage shows over a scene being worked on: the floor of the free view, and outlines. */

/** The same three as the handles have. */
export const AXIS_COLORS = ["#ff5a52", "#6fd35b", "#5b9dff"] as const;

const known = new Map<string, Vec3>();
/** Any CSS colour as three numbers from 0 to 1. */
function rgb(css: string): Vec3 {
  let found = known.get(css);
  if (!found) {
    const ctx = new OffscreenCanvas(1, 1).getContext("2d");
    if (!ctx) return [0.4, 0.86, 0.75];
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    found = [(r as number) / 255, (g as number) / 255, (b as number) / 255];
    known.set(css, found);
  }
  return found;
}

export function sceneGuides(
  canvas: HTMLCanvasElement,
  doc: RuneDocument,
  view: ViewState,
): LayerGuides | null {
  if (view.playing) return null;
  const comp = doc.compositions?.[view.compositionId];
  const layer = activeScene(comp, view);
  const scene = doc.scenes?.[layer?.props.sceneId ?? ""];
  if (!comp || !layer || !scene) return null;
  const orbit = orbitIn(comp, view);
  const [r, g, b, a] = resolveColor(doc, comp.background);
  const light = a > 0.5 && 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45;
  const axis = orbit ? flatAxis(orbit) : null;
  const picked = view.meshEdit ? [] : family(scene, view.objects);
  if (!(orbit && view.floor) && !picked.length) return null;
  const scale = window.devicePixelRatio || 1;
  const accent = getComputedStyle(canvas).getPropertyValue("--scene-pick").trim();
  return {
    layerId: layer.id,
    ...(orbit &&
      view.floor && {
        grid: {
          axis: axis ?? 1,
          at: axis === 0 || axis === 2 ? 0 : (scene.ground?.y.v ?? 0),
          color: light ? ([0, 0, 0] as const) : ([1, 1, 1] as const),
          axes: [rgb(AXIS_COLORS[0]), rgb(AXIS_COLORS[1]), rgb(AXIS_COLORS[2])] as const,
          ...(axis !== null && axis !== 1 && { behind: true }),
        },
      }),
    ...(picked.length && {
      outline: { objects: picked, color: rgb(accent || "#ff9d2e"), width: 2 * scale },
    }),
  };
}
