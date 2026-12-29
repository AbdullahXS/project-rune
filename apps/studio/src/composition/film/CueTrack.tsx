import type { PointerEvent as ReactPointerEvent } from "react";
import { seek } from "../actions.ts";
import { useSession, useView } from "../context.tsx";
import { drag, isFree } from "../gesture.ts";
import type { Axis } from "../TrackRow.tsx";
import { snapTime } from "../timeline-math.ts";
import { type CaptionLayer, moveCue, putCues, trimCue, zero } from "./captions.ts";

/** The subtitles of a layer on its bar: drag to move, pull an end to trim. */
export function CueTrack({ layer, axis }: { layer: CaptionLayer; axis: Axis }) {
  const session = useSession();
  const picked = useView((s) => (s.layers.at(-1) === layer.id ? s.cue : null));
  const base = zero(layer);
  const right = Math.min(layer.end, axis.left + axis.width / axis.pps);
  const left = Math.max(layer.start, axis.left);
  const { cues } = layer.props;
  const down = (e: ReactPointerEvent, i: number, part: "move" | "start" | "end") => {
    const cue = cues[i];
    if (e.button !== 0 || !cue || session.view.getState().cut !== "select") return;
    e.preventDefault();
    e.stopPropagation();
    const view = session.view.getState();
    view.play(false);
    view.selectLayers([layer.id]);
    view.set({ cue: i, keys: [] });
    if (layer.locked) return;
    const comp = session.comp();
    const anchor = (part === "end" ? cue.end : cue.start) + base;
    const times = [
      view.time,
      ...cues.flatMap((c, n) => (n === i ? [] : [c.start + base, c.end + base])),
    ];
    const edit = session.begin(part === "move" ? "Move subtitle" : "Trim subtitle");
    drag(e, {
      move(ev, dx) {
        let t = anchor + dx / axis.pps;
        if (!isFree(ev)) t = snapTime(t, times, axis.pps);
        const next =
          part === "move" ? moveCue(comp, layer, i, t - anchor) : trimCue(comp, layer, i, part, t);
        edit.update(putCues(comp, layer, next));
      },
      end(moved) {
        if (moved) edit.commit();
        else {
          edit.cancel();
          seek(session, cue.start + base);
        }
      },
      cancel: () => edit.cancel(),
    });
  };
  // Closer than this they are one stripe; drawing thousands of them would only cost time.
  const least = 3 / axis.pps;
  let last = Number.NEGATIVE_INFINITY;
  return (
    <>
      {cues.map((c, i) => {
        const [from, to] = [c.start + base, c.end + base];
        if (to <= left || from >= right || (to < last + least && picked !== i)) return null;
        last = to;
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: a subtitle is known by its number
            key={i}
            className="tl-cue"
            data-testid={`cue-${i + 1}`}
            data-active={picked === i || undefined}
            style={{
              left: (from - layer.start) * axis.pps,
              width: Math.max(2, (to - from) * axis.pps),
            }}
            onPointerDown={(e) => down(e, i, "move")}
          >
            {(to - from) * axis.pps > 24 ? c.text.replace(/\n/g, " ") : null}
            <i data-side="start" onPointerDown={(e) => down(e, i, "start")} />
            <i data-side="end" onPointerDown={(e) => down(e, i, "end")} />
          </span>
        );
      })}
    </>
  );
}
