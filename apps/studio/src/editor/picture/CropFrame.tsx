/** Crop mode: the whole source, with a frame around the part that is kept. */
import type { PictureGeometry } from "@rune/compiler";
import { useRef } from "react";
import { type Crop, dragCrop, dragRatio } from "./picture-model.ts";

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const NUDGE: Record<string, [number, number]> = {
  ArrowLeft: [-0.01, 0],
  ArrowRight: [0.01, 0],
  ArrowUp: [0, -0.01],
  ArrowDown: [0, 0.01],
};

export function CropFrame({
  url,
  crop,
  picture,
  ratio,
  onChange,
}: {
  url: string | undefined;
  crop: Crop;
  picture: PictureGeometry | null;
  /** Shape to hold, in shares of the source; null is free. */
  ratio: number | null;
  onChange: (crop: Crop) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: string; x: number; y: number; from: Crop } | null>(null);
  const percent = (n: number) => `${n * 100}%`;
  const moved = (from: Crop, handle: string, dx: number, dy: number) =>
    ratio ? dragRatio(from, handle, dx, dy, ratio) : dragCrop(from, handle, dx, dy);

  return (
    <div
      ref={stage}
      className="picture-crop"
      onPointerDown={(e) => {
        const handle = (e.target as HTMLElement).dataset.handle;
        if (!handle) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { handle, x: e.clientX, y: e.clientY, from: crop };
      }}
      onPointerMove={(e) => {
        const at = drag.current;
        const box = stage.current?.getBoundingClientRect();
        if (!at || !box) return;
        const dx = (e.clientX - at.x) / box.width;
        const dy = (e.clientY - at.y) / box.height;
        onChange(moved(at.from, at.handle, dx, dy));
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        if (drag.current) onChange(drag.current.from);
        drag.current = null;
      }}
    >
      <img
        src={url}
        alt=""
        draggable={false}
        style={
          picture?.tilt
            ? {
                transformOrigin: `${percent(crop.x + crop.width / 2)} ${percent(crop.y + crop.height / 2)}`,
                transform: `rotate(${picture.tilt}deg) scale(${picture.grow})`,
              }
            : undefined
        }
      />
      <button
        type="button"
        data-handle="move"
        aria-label="Crop area"
        title="Drag or use the arrow keys"
        style={{
          left: percent(crop.x),
          top: percent(crop.y),
          width: percent(crop.width),
          height: percent(crop.height),
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && drag.current) {
            e.preventDefault();
            e.stopPropagation();
            onChange(drag.current.from);
            drag.current = null;
            return;
          }
          const step = NUDGE[e.key];
          if (!step) return;
          e.preventDefault();
          // Shift resizes from the bottom right corner instead of moving.
          onChange(moved(crop, e.shiftKey ? "se" : "move", ...step));
        }}
      >
        <span className="picture-thirds" aria-hidden />
        {HANDLES.map((h) => (
          <span key={h} data-handle={h} data-at={h} />
        ))}
      </button>
    </div>
  );
}
