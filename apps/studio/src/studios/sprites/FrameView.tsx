/** One frame, large and sharp, with its neighbours shining through and a grid along the pixels. */
import { type Frame, onion } from "@rune/sprites";
import { useEffect, useMemo, useRef } from "react";
import { paintOn, useZoom } from "./view.ts";

export interface Skin {
  before: number;
  after: number;
}

export function FrameView({
  frames,
  index,
  skin,
  grid,
  label,
}: {
  frames: readonly Frame[];
  index: number;
  skin: Skin | null;
  grid: boolean;
  label: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useMemo(() => {
    const at = (i: number) => frames[i]?.pixels;
    const current = at(index);
    if (!current || !skin) return current;
    const near = (count: number, step: 1 | -1) =>
      Array.from({ length: count }, (_, k) => at(index + step * (k + 1))).filter((p) => !!p);
    return onion(current, near(skin.before, -1), near(skin.after, 1));
  }, [frames, index, skin]);

  const { host, zoom } = useZoom(shown);
  useEffect(() => paintOn(canvas.current, shown), [shown]);

  return (
    <div className="sp-room" ref={host}>
      {shown ? (
        <div
          className="sp-frame"
          data-grid={(grid && zoom >= 4) || undefined}
          style={{
            width: shown.width * zoom,
            height: shown.height * zoom,
            ["--px" as string]: `${zoom}px`,
          }}
        >
          <canvas ref={canvas} role="img" aria-label={label} />
        </div>
      ) : null}
    </div>
  );
}
