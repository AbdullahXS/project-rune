import type { Distance } from "../geometry/measure.ts";
import { distances } from "../geometry/measure.ts";
import { type Rect, union } from "../geometry/rect.ts";
import { HANDLES, type Handle } from "../geometry/resize.ts";
import type { Row } from "../geometry/spacing.ts";
import { useEditor } from "../store-context.tsx";
import type { Box } from "./dom.ts";
import type { Preview } from "./gestures.ts";
import { CORNERS, type Corner, type LayoutHandles, SIDES, type Side } from "./handle-gestures.ts";
import type { Axis } from "./Rulers.tsx";

export interface SelectionBox extends Box {
  id: string;
  tag: string;
}

/** What somebody else has selected; `tag` is their name. */
export interface TheirBox extends SelectionBox {
  hue: number;
}

/** What the selection offers besides its size. Measured together with the boxes. */
export interface Extras {
  corners: Record<Corner, number> | null;
  layout: LayoutHandles | null;
  row: Row | null;
}
export const NO_EXTRAS: Extras = { corners: null, layout: null, row: null };

/** What was grabbed. */
export type Grab =
  | { kind: "resize"; handle: Handle }
  | { kind: "rotate" }
  | { kind: "radius"; corner: Corner }
  | { kind: "padding"; side: Side }
  | { kind: "gap"; axis: "x" | "y" }
  | { kind: "space"; at: number }
  | { kind: "repeat"; handle: "e" | "s" | "se" };

const AT: Record<Handle, [number, number]> = {
  nw: [0, 0],
  n: [50, 0],
  ne: [100, 0],
  e: [100, 50],
  se: [100, 100],
  s: [50, 100],
  sw: [0, 100],
  w: [0, 50],
};
const TURN: Record<Handle, number> = {
  n: 0,
  ne: 45,
  e: 90,
  se: 135,
  s: 180,
  sw: 225,
  w: 270,
  nw: 315,
};
const CURSORS = ["ns", "nesw", "ew", "nwse"];

/** The arrow that points across the edge, also when the element is turned. */
const cursorOf = (handle: Handle, rotate: number) =>
  `${CURSORS[((Math.round((TURN[handle] + rotate) / 45) % 4) + 4) % 4]}-resize`;

const boxStyle = (b: Rect & { rotate?: number }): React.CSSProperties => ({
  left: b.x,
  top: b.y,
  width: b.w,
  height: b.h,
  ...(b.rotate && { transform: `rotate(${b.rotate}deg)` }),
});

/** Room on screen, in pixels, that each kind of handle needs. */
const ROOM = { edges: 28, corners: 72, layout: 40, tag: 24 };

function Lines({ items, kind }: { items: readonly Distance[]; kind: "measure" | "spacing" }) {
  return items.map((d) => (
    <div
      key={`${d.axis}${d.x},${d.y}`}
      className={`measure measure-${d.axis}`}
      data-kind={kind}
      data-testid={kind}
      style={{ left: d.x, top: d.y, [d.axis === "x" ? "width" : "height"]: d.length }}
    >
      <span>{Math.round(d.length)}</span>
    </div>
  ));
}

/** Drawn over the frame in page coordinates; `--inv` keeps handles the same size on screen. */
export function Overlay({
  scale,
  hover,
  boxes,
  others,
  handles,
  rotatable,
  extras,
  repeating,
  dragging,
  preview,
  guides,
  page,
  onGrab,
  onFit,
  onGuideDrag,
  onGuideKey,
}: {
  scale: number;
  hover: SelectionBox | null;
  boxes: SelectionBox[];
  others: TheirBox[];
  handles: readonly Handle[];
  rotatable: boolean;
  extras: Extras;
  repeating: boolean;
  dragging: boolean;
  preview: Preview;
  guides: { x: number[]; y: number[] };
  page: { w: number; h: number };
  onGrab: (grab: Grab, e: React.PointerEvent) => void;
  /** Double-click on an edge: the content decides that size. */
  onFit: (handle: Handle) => void;
  onGuideDrag: (axis: Axis, index: number, e: React.PointerEvent) => void;
  onGuideKey: (axis: Axis, index: number, e: React.KeyboardEvent) => void;
}) {
  const single = boxes.length === 1 ? boxes[0] : undefined;
  const alt = useEditor((s) => s.measuring);
  const frame: (Rect & { rotate: number }) | null =
    single ?? (boxes.length > 1 ? { ...union(boxes), rotate: 0 } : null);
  // With Alt held: from the selection to what is under the pointer, else to the page.
  const measured =
    alt && single && !dragging
      ? distances(
          single,
          hover && hover.id !== single.id ? hover : { x: 0, y: 0, w: page.w, h: page.h },
        )
      : [];
  const wide = (frame?.w ?? 0) * scale;
  const tall = (frame?.h ?? 0) * scale;
  const small = Math.min(wide, tall);
  const shown = handles.filter((h) =>
    h.length === 2 ? true : h === "n" || h === "s" ? wide > ROOM.edges : tall > ROOM.edges,
  );
  const { corners, layout, row } = extras;
  const quiet = dragging || repeating;
  const label = preview.draft && !frame ? preview.draft : (preview.draft ?? frame);

  return (
    <div
      className="overlay-layer"
      data-dragging={dragging ? "" : undefined}
      style={{ "--inv": 1 / scale } as React.CSSProperties}
    >
      {(["x", "y"] as const).map((axis) =>
        guides[axis].map((value, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: guides have no identity of their own
            key={`${axis}${i}`}
            type="button"
            className={`guide guide-${axis}`}
            style={axis === "x" ? { left: value } : { top: value }}
            aria-label={`${axis === "x" ? "Vertical" : "Horizontal"} guide at ${value}. Arrow keys move, Delete removes.`}
            onPointerDown={(e) => onGuideDrag(axis, i, e)}
            onKeyDown={(e) => onGuideKey(axis, i, e)}
          />
        )),
      )}
      {preview.ghosts?.map((g) => (
        <div key={`${g.x},${g.y}`} className="ghost" data-testid="ghost" style={boxStyle(g)} />
      ))}
      {preview.lines.x.map((x) => (
        <div key={`sx${x}`} className="snap-line snap-x" style={{ left: x, height: page.h }} />
      ))}
      {preview.lines.y.map((y) => (
        <div key={`sy${y}`} className="snap-line snap-y" style={{ top: y, width: page.w }} />
      ))}
      {hover && !dragging ? (
        <div className="hover-box" aria-hidden style={boxStyle(hover)} />
      ) : null}

      {others.map((b) => (
        <div
          key={`${b.tag}${b.id}`}
          className="their-box"
          data-testid="their-box"
          data-hue={b.hue}
          aria-hidden
          style={boxStyle(b)}
        >
          <span>{b.tag}</span>
        </div>
      ))}
      {boxes.map((b) => (
        <div key={b.id} className="sel-box" data-part={single ? undefined : ""} style={boxStyle(b)}>
          {single && b.tag && !dragging && wide > ROOM.tag ? (
            <span className="sel-tag">{b.tag}</span>
          ) : null}
        </div>
      ))}

      {frame ? (
        <div
          className="sel-frame"
          aria-hidden
          style={boxStyle(frame)}
          data-many={single ? undefined : ""}
        >
          {rotatable && !quiet
            ? CORNERS.map((c) => (
                <div
                  key={c}
                  className="turn-zone"
                  data-corner={c}
                  data-testid={`rotate-${c}`}
                  style={{ left: `${AT[c][0]}%`, top: `${AT[c][1]}%` }}
                  onPointerDown={(e) => onGrab({ kind: "rotate" }, e)}
                />
              ))
            : null}
          {rotatable && !quiet ? (
            // Fingers cannot find the corners that turn, so there is one that can be seen.
            <div
              className="turn-knob"
              data-testid="rotate-knob"
              onPointerDown={(e) => onGrab({ kind: "rotate" }, e)}
            />
          ) : null}
          {quiet
            ? null
            : shown.map((h) => (
                // biome-ignore lint/a11y/noStaticElementInteractions: pointer handles; size is typed in the inspector
                <div
                  key={h}
                  className={h.length === 1 ? "edge" : "handle"}
                  data-handle={h}
                  data-testid={`handle-${h}`}
                  style={{
                    ...(h.length === 2 && { left: `${AT[h][0]}%`, top: `${AT[h][1]}%` }),
                    cursor: cursorOf(h, frame.rotate),
                  }}
                  onPointerDown={(e) => onGrab({ kind: "resize", handle: h }, e)}
                  onDoubleClick={() => onFit(h)}
                />
              ))}
          {repeating && !dragging
            ? (["e", "s", "se"] as const).map((h) => (
                <div
                  key={h}
                  className="repeat-handle"
                  data-testid={`repeat-${h}`}
                  style={{ left: `${AT[h][0]}%`, top: `${AT[h][1]}%`, cursor: cursorOf(h, 0) }}
                  onPointerDown={(e) => onGrab({ kind: "repeat", handle: h }, e)}
                />
              ))
            : null}
          {single && corners && !quiet && small > ROOM.corners
            ? CORNERS.map((c) => {
                // Far enough inside to stay clear of the corner handle.
                const inset = Math.min(
                  Math.max(corners[c], 14 / scale),
                  Math.min(single.w, single.h) / 2,
                );
                return (
                  <div
                    key={c}
                    className="radius-dot"
                    data-testid={`radius-${c}`}
                    style={{
                      left: c.includes("w") ? inset : single.w - inset,
                      top: c.includes("n") ? inset : single.h - inset,
                    }}
                    onPointerDown={(e) => onGrab({ kind: "radius", corner: c }, e)}
                  />
                );
              })
            : null}
          {single && layout && !quiet && small > ROOM.layout
            ? SIDES.map((side) => {
                const size = layout.padding[side];
                const across = side === "top" || side === "bottom";
                return (
                  <div
                    key={side}
                    className="pad"
                    data-side={side}
                    data-testid={`pad-${side}`}
                    style={{ [across ? "height" : "width"]: size }}
                  >
                    <i onPointerDown={(e) => onGrab({ kind: "padding", side }, e)} />
                  </div>
                );
              })
            : null}
        </div>
      ) : null}

      {single && layout && !single.rotate && !quiet && small > ROOM.layout
        ? layout.gaps.map((g, i) => (
            <div
              key={`${g.rect.x},${g.rect.y}`}
              className="gap"
              data-axis={g.axis}
              data-testid={`gap-${i}`}
              style={boxStyle(g.rect)}
            >
              <i onPointerDown={(e) => onGrab({ kind: "gap", axis: g.axis }, e)} />
            </div>
          ))
        : null}
      {!single && row && !quiet
        ? row.gaps.map((g, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: the place in the row is the identity
              key={i}
              className="space"
              data-axis={g.axis}
              data-equal={row.gap !== null ? "" : undefined}
              data-testid={`space-${i}`}
              style={{
                left: g.axis === "x" ? g.x + g.length / 2 : g.x,
                top: g.axis === "y" ? g.y + g.length / 2 : g.y,
              }}
              onPointerDown={(e) => onGrab({ kind: "space", at: i }, e)}
            />
          ))
        : null}

      <Lines items={measured} kind="measure" />
      <Lines items={preview.hints ?? []} kind="spacing" />
      {preview.marquee ? <div className="marquee" style={boxStyle(preview.marquee)} /> : null}
      {preview.art ? (
        <div
          className="draft-art"
          style={boxStyle(preview.art.rect)}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: written by our own SVG serialiser
          dangerouslySetInnerHTML={{ __html: preview.art.svg }}
        />
      ) : null}
      {preview.draft ? (
        <div
          className="draft-box"
          data-art={preview.art ? "" : undefined}
          style={boxStyle(preview.draft)}
        />
      ) : null}
      {preview.path ? (
        <svg className="draft-path" aria-hidden width={page.w} height={page.h}>
          <path d={preview.path.d} stroke={preview.path.color} strokeWidth={preview.path.width} />
        </svg>
      ) : null}
      {preview.bar ? <div className="insert-bar" style={boxStyle(preview.bar)} /> : null}
      {preview.sample ? (
        <div
          className="sample"
          data-testid="sample"
          style={{ left: preview.sample.point.x, top: preview.sample.point.y }}
        >
          <i style={{ background: preview.sample.color }} />
          {preview.sample.label}
        </div>
      ) : null}
      {label && (preview.label || (frame && !dragging && !repeating)) ? (
        <output
          className="size-pill"
          data-testid="size-pill"
          data-live={preview.label ? "" : undefined}
          aria-live="off"
          style={pillAt(label)}
        >
          {preview.label ?? `${Math.round(label.w)} × ${Math.round(label.h)}`}
        </output>
      ) : null}
    </div>
  );
}

/** Under the element, whatever its angle. */
function pillAt(b: Rect & { rotate?: number }): React.CSSProperties {
  const a = ((b.rotate ?? 0) * Math.PI) / 180;
  const half = (Math.abs(b.w * Math.sin(a)) + Math.abs(b.h * Math.cos(a))) / 2;
  return { left: b.x + b.w / 2, top: b.y + b.h / 2 + half };
}

export const ALL_HANDLES = HANDLES;
