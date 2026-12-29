import type { RuneDocument } from "@rune/document";
import { Clapperboard } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { storeBundled } from "../../create/pictures.ts";
import { reportError } from "../../engine/errors.ts";
import { useSeen } from "./use-seen.ts";

/** A film as a still from the real engine, in the shape of its frame; `at` is the second to show. */
export function FilmThumb({ doc, at }: { doc: RuneDocument; at?: number | undefined }) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"waiting" | "drawn" | "failed">("waiting");
  const comp = Object.values(doc.compositions ?? {})[0];
  useEffect(() => {
    const target = canvas.current;
    if (!seen || !target) return;
    let live = true;
    const width = Math.max(160, target.clientWidth) * Math.min(2, window.devicePixelRatio || 1);
    storeBundled(doc)
      .then(() => import("./film-stills.ts"))
      .then(({ drawStill }) => drawStill(doc, target, width, () => live, at))
      .then(() => live && setState("drawn"))
      .catch((error) => {
        // Without a graphics card there is no still; the film itself says so when it opens.
        reportError(error, "film preview");
        if (live) setState("failed");
      });
    return () => {
      live = false;
    };
  }, [seen, doc, at]);
  if (!comp) return null;
  return (
    <span ref={ref} className="thumb" aria-hidden>
      <span
        className="film-still"
        data-state={state}
        style={{ aspectRatio: `${comp.width} / ${comp.height}` }}
        data-tall={comp.height > comp.width * 0.75 ? "" : undefined}
      >
        <canvas ref={canvas} />
        {state === "failed" ? <Clapperboard size={20} strokeWidth={1.5} /> : null}
      </span>
    </span>
  );
}
