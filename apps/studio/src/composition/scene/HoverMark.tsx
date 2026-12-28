import { useView } from "../context.tsx";
import { sceneOf, toSceneTime } from "./bind.ts";
import type { Probe, SceneStage } from "./moves.ts";
import { cornerMarks } from "./SceneOverlay.tsx";
import { sightOf, toComp } from "./view.ts";

/** Says what a press would pick. Apart from the overlay, so that looking around stays light. */
export function HoverMark({ stage, probe }: { stage: SceneStage; probe: Probe }) {
  const id = useView((s) => (s.hover && !s.objects.includes(s.hover) ? s.hover : null));
  const { model, layer, screen } = stage;
  const scene = sceneOf(layer);
  const sight = sightOf(model.frame(layer.id));
  if (!id || !scene || !sight) return null;
  const show = (p: [number, number, number]) => {
    const c = toComp(sight, p);
    return c && screen(c);
  };
  const d = cornerMarks(probe, sight, scene, id, toSceneTime(layer, model.time), show);
  return d ? <path d={d} className="ov-hover" data-testid="object-hover" /> : null;
}
