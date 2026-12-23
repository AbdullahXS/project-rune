/** Crop mode: the whole source, with a frame around the part that is kept. */
import { useRef } from "react";
import { type Crop, dragCrop } from "./picture-model.ts";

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
  onChange,
}: {
  url: string | undefined;
  crop: Crop;
  onChange: (crop: Crop) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: string; x: number; y: number; from: Crop } | null>(null);
  const percent = (n: number) => `${n * 100}%`;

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
        onChange(dragCrop(at.from, at.handle, dx, dy));
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
    >
      <img src={url} alt="" draggable={false} />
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
          const step = NUDGE[e.key];
          if (!step) return;
          e.preventDefault();
          // Shift resizes from the bottom right corner instead of moving.
          onChange(dragCrop(crop, e.shiftKey ? "se" : "move", ...step));
        }}
      >
        {HANDLES.map((h) => (
          <span key={h} data-handle={h} data-at={h} />
        ))}
      </button>
    </div>
  );
}
