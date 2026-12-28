import { TRANSITIONS } from "@rune/document";
import { snapToFrame, type TransitionSpan } from "@rune/motion";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useSession } from "../context.tsx";
import { drag } from "../gesture.ts";
import type { Axis } from "../TrackRow.tsx";
import { toX } from "../timeline-math.ts";
import { setTransitionValue } from "./transitions.ts";

/** A transition on the bar of the clip that carries it. Its ends set the length. */
export function TransitionMark({ span, axis }: { span: TransitionSpan; axis: Axis }) {
  const session = useSession();
  const { owner, settings } = span;
  const at = {
    owner,
    settings,
    path: span.to ? ("transitionIn" as const) : ("transitionOut" as const),
  };
  const align = "align" in settings ? (settings.align ?? "center") : "center";
  const set = (duration: number) => {
    const comp = session.comp();
    const frame = 1 / comp.fps;
    return setTransitionValue(
      comp,
      at,
      "duration",
      Math.max(frame, snapToFrame(duration, comp.fps)),
    );
  };
  const pull = (e: ReactPointerEvent, side: -1 | 1) => {
    if (e.button !== 0 || owner.locked) return;
    e.preventDefault();
    e.stopPropagation();
    const edit = session.begin("Transition length");
    // Around the cut both ends move together.
    const both = span.from && span.to && align === "center" ? 2 : 1;
    drag(e, {
      move: (_, dx) => edit.update(set(settings.duration + (side * dx * both) / axis.pps)),
      end: (moved) => (moved ? edit.commit() : edit.cancel()),
      cancel: () => edit.cancel(),
    });
  };
  const x = toX(span.start, axis.left, axis.pps);
  const width = Math.max(6, (span.end - span.start) * axis.pps);
  if (x + width < 0 || x > axis.width) return null;
  const name = owner.type === "audio" ? "Crossfade" : TRANSITIONS[settings.kind].label;
  return (
    <button
      type="button"
      className="tl-transition"
      aria-label={`${name} ${span.to ? "into" : "out of"} ${owner.name}`}
      title={name}
      style={{ left: x, width }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => session.view.getState().selectLayers([owner.id])}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          e.stopPropagation();
          const by = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 10 : 1);
          session.run(
            set(settings.duration + by / session.comp().fps),
            "Transition length",
            `transition:${owner.id}`,
          );
        } else if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          e.stopPropagation();
          session.run(
            [
              {
                type: "layer.set",
                params: { compositionId: session.comp().id, layerId: owner.id, path: at.path },
              },
            ],
            "Remove transition",
          );
        }
      }}
    >
      <i data-side="start" onPointerDown={(e) => pull(e, -1)} />
      <i data-side="end" onPointerDown={(e) => pull(e, 1)} />
    </button>
  );
}
