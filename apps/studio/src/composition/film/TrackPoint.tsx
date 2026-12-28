import type { Composition, RuneDocument, Vec2 } from "@rune/document";
import { apply, invert, layerMatrix } from "@rune/motion";
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useView } from "../context.tsx";
import { drag } from "../gesture.ts";
import type { Session } from "../session.ts";

/** The piece of footage to follow: drag it to its place, its corner for its size. */
export function TrackPoint({
  session,
  doc,
  comp,
  time,
  toScreen,
  pointer,
}: {
  session: Session;
  doc: RuneDocument;
  comp: Composition;
  time: number;
  toScreen(p: Vec2): Vec2;
  pointer(e: { clientX: number; clientY: number }): Vec2;
}) {
  const mark = useView((s) => s.track);
  const layer = mark && comp.layers[mark.layerId];
  const asset = layer?.type === "video" ? doc.assets[layer.props.assetId] : undefined;
  if (!mark || !layer || asset?.kind !== "video") return null;
  const matrix = layerMatrix(comp, layer, time);
  const back = invert(matrix);
  if (!back) return null;
  const { width, height } = asset.storage;
  const { at, radius } = mark;
  const set = (next: { at?: Vec2; radius?: number }) => {
    const [x, y] = next.at ?? at;
    session.view.getState().set({
      track: {
        ...mark,
        at: [
          Math.min(width / 2, Math.max(-width / 2, x)),
          Math.min(height / 2, Math.max(-height / 2, y)),
        ],
        radius: Math.min(Math.min(width, height) / 4, Math.max(4, next.radius ?? radius)),
      },
    });
  };
  const local = (e: { clientX: number; clientY: number }) => apply(back, pointer(e));
  const start = (e: ReactPointerEvent, sizing: boolean) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    session.view.getState().play(false);
    const from = local(e);
    drag(e, {
      move(ev) {
        const to = local(ev);
        if (sizing) {
          set({ radius: Math.max(Math.abs(to[0] - at[0]), Math.abs(to[1] - at[1])) });
        } else set({ at: [at[0] + to[0] - from[0], at[1] + to[1] - from[1]] });
      },
      end() {},
      cancel: () => session.view.getState().set({ track: mark }),
    });
  };
  const onKey = (e: KeyboardEvent) => {
    const by = e.shiftKey ? 10 : 1;
    const x = e.key === "ArrowRight" ? by : e.key === "ArrowLeft" ? -by : 0;
    const y = e.key === "ArrowDown" ? by : e.key === "ArrowUp" ? -by : 0;
    if (!x && !y) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.altKey) set({ radius: radius + x - y });
    else set({ at: [at[0] + x, at[1] + y] });
  };
  const place = (dx: number, dy: number) =>
    toScreen(apply(matrix, [at[0] + dx * radius, at[1] + dy * radius]));
  const [x, y] = place(0, 0);
  const corner = place(1, 1);
  const box = [place(-1, -1), place(1, -1), corner, place(-1, 1)];
  return (
    <g className="ov-point">
      {/* biome-ignore lint/a11y/useSemanticElements: a handle on the picture */}
      <polygon
        points={box.map((p) => p.join(",")).join(" ")}
        className="ov-track"
        role="button"
        tabIndex={0}
        aria-label="Point to track"
        data-testid="track-point"
        onPointerDown={(e) => start(e, false)}
        onKeyDown={onKey}
      />
      <path d={`M${x - 6} ${y}h12M${x} ${y - 6}v12`} />
      <circle
        cx={corner[0]}
        cy={corner[1]}
        r={5}
        className="ov-track-size"
        data-testid="track-size"
        onPointerDown={(e) => start(e, true)}
      />
    </g>
  );
}
