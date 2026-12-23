import { loadEngine } from "./engine.ts";
import type { Box } from "./geometry.ts";
import type { Session } from "./session.ts";
import { stageModel } from "./stage-model.ts";

/** A layer's own rectangle now, for placing a new mask; the whole frame when it has none. */
export async function layerBox(session: Session, layerId: string): Promise<Box> {
  const comp = session.comp();
  const whole = { x: -comp.width / 2, y: -comp.height / 2, width: comp.width, height: comp.height };
  try {
    const engine = await loadEngine();
    const { doc } = session.editor.getState();
    const placed = stageModel(engine, doc, comp, session.view.getState().time).place(layerId);
    const box = placed?.box;
    return box && box.width > 1 && box.height > 1 ? box : whole;
  } catch {
    return whole;
  }
}
