/** Marks that other parts of Rune put on the ruler, such as the comments of a client. */
import { useEffect, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { entriesOf } from "../../entries/index.ts";
import type { TimelineMark } from "../../entries/types.ts";
import { seek } from "../actions.ts";
import { useSession } from "../context.tsx";
import type { Axis } from "../TrackRow.tsx";
import { toX } from "../timeline-math.ts";

export function EntryMarks({ axis }: { axis: Axis }) {
  const session = useSession();
  const [marks, setMarks] = useState<Readonly<Record<string, readonly TimelineMark[]>>>({});
  useEffect(() => {
    const film = { store: session.editor, compositionId: session.comp().id };
    const stops = entriesOf("marks").map(({ id, watch }) => {
      let live = true;
      const stop = watch(film, (list) => live && setMarks((all) => ({ ...all, [id]: list })));
      return () => {
        live = false;
        stop();
      };
    });
    return () => {
      for (const stop of stops) {
        try {
          stop();
        } catch (error) {
          reportError(error, "film marks");
        }
      }
      setMarks({});
    };
  }, [session]);
  return Object.entries(marks).flatMap(([source, list]) =>
    list.map((mark) => {
      const left = toX(mark.start, axis.left, axis.pps);
      const width = mark.end === undefined ? 0 : Math.max(0, mark.end - mark.start) * axis.pps;
      if (left + width < 0 || left > axis.width) return null;
      return (
        <button
          key={`${source}:${mark.id}`}
          type="button"
          className="tl-mark"
          data-long={width > 0 || undefined}
          title={mark.label}
          aria-label={mark.label}
          style={{ left, ...(width > 0 && { width }) }}
          // The ruler underneath would begin to scrub.
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            seek(session, mark.start);
            mark.open?.();
          }}
        />
      );
    }),
  );
}
