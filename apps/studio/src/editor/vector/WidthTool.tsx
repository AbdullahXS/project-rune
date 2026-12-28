/** The width tool on the canvas: drag beside a line to make it wider or narrower there. */
import type { VectorAsset, WidthPoint } from "@rune/document";
import {
  frameAt,
  type Point,
  placeOn,
  profileOf,
  serializePath,
  shapeSegments,
  widthAt,
} from "@rune/graphics";
import { hasLine, putWidth, type WidthPart, widthByKey, withProfile } from "./line-widths.ts";
import { type Leaf, toArtwork, toLocal } from "./model.ts";
import "./lines.css";

export interface Dragging {
  move(p: Point, e: { altKey: boolean }): void;
  end(): void;
}

export function WidthTool({
  asset,
  stored,
  id,
  unit,
  chosen,
  onChoose,
  toArt,
  onBegin,
  preview,
  commit,
}: {
  /** What shows now, and what the change starts from. */
  asset: VectorAsset;
  stored: VectorAsset;
  id: string;
  /** One screen pixel in artwork units. */
  unit: number;
  chosen: number | null;
  onChoose: (index: number | null) => void;
  toArt: (e: { clientX: number; clientY: number }) => Point;
  /** Hands the drag to the editor, so that Escape ends it like any other. */
  onBegin: (e: React.PointerEvent, drag: Dragging) => void;
  preview: (next: VectorAsset | null) => void;
  commit: (next: VectorAsset, label: string, key?: string) => void;
}) {
  const shown = asset.nodes[id] as Leaf | undefined;
  const node = stored.nodes[id] as Leaf | undefined;
  if (!shown || !node || !hasLine(shown)) return null;
  const segments = shapeSegments(shown);
  const half = (shown.strokeWidth ?? 1) / 2;
  const profile = profileOf(shown);
  const d = serializePath(segments);
  const [origin, across, down] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
  ].map((p) => toArtwork(asset, id, p)) as [Point, Point, Point];
  const matrix = [
    across.x - origin.x,
    across.y - origin.y,
    down.x - origin.x,
    down.y - origin.y,
    origin.x,
    origin.y,
  ];

  const begin = (
    e: React.PointerEvent,
    /** Null for a point that is not in the list yet. */
    index: number | null,
    point: WidthPoint,
    part: WidthPart,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const start = toLocal(stored, id, toArt(e));
    let last: VectorAsset | null = null;
    const put = (next: WidthPoint) => {
      const made = putWidth(profile, index, next);
      onChoose(made.index);
      return withProfile(stored, id, made.profile);
    };
    onBegin(e, {
      move(p, ev) {
        const at = toLocal(stored, id, p);
        if (!last && Math.hypot(at.x - start.x, at.y - start.y) < 2 * unit) return;
        if (part === "middle") {
          const place = placeOn(segments, at, 0);
          if (place) {
            last = put({ ...point, at: place.at });
            preview(last);
          }
          return;
        }
        const frame = frameAt(segments, point.at);
        if (!frame) return;
        const out = (q: Point) => q.x * frame.normal.x + q.y * frame.normal.y;
        const by = ((out(at) - out(start)) * (part === "left" ? 1 : -1)) / half;
        // Alt leaves the other side alone.
        const side = (one: "left" | "right") =>
          ev.altKey && one !== part ? point[one] : Math.max(0, point[one] + by);
        last = put({ at: point.at, left: side("left"), right: side("right") });
        preview(last);
      },
      end() {
        if (last) commit(last, "Change line width");
        // A click on the line itself adds a point that changes nothing yet.
        else if (index === null) commit(put(point), "Add width point");
      },
    });
  };
  const onKeyDown = (index: number, part: WidthPart) => (e: React.KeyboardEvent) => {
    const done = widthByKey(profile, index, part, e);
    if (!done) return;
    e.preventDefault();
    e.stopPropagation();
    onChoose(done.index);
    commit(withProfile(stored, id, done.profile), done.label, done.key);
  };

  return (
    <g>
      <path
        className="wt-line"
        data-testid="width-line"
        d={d}
        transform={`matrix(${matrix.join(" ")})`}
        style={{ strokeWidth: Math.max(14, (half * 2) / unit) }}
        onPointerDown={(e) => {
          const place = placeOn(segments, toLocal(stored, id, toArt(e)));
          if (!place) return;
          begin(e, null, widthAt(profile, place.at), place.beside < 0 ? "right" : "left");
        }}
      />
      <path className="wt-spine" d={d} transform={`matrix(${matrix.join(" ")})`} />
      {profile.map((point, i) => {
        const frame = frameAt(segments, point.at);
        if (!frame) return null;
        const place = (by: number) =>
          toArtwork(asset, id, {
            x: frame.point.x + frame.normal.x * by * half,
            y: frame.point.y + frame.normal.y * by * half,
          });
        const at = place(0);
        const [left, right] = [place(point.left), place(-point.right)];
        const name = `Width point ${i + 1} of ${profile.length}`;
        const knob = (part: WidthPart, p: Point) => ({
          "data-chosen": chosen === i || undefined,
          tabIndex: 0,
          role: "slider",
          "aria-label": part === "middle" ? name : `${name}, ${part}`,
          "aria-valuemin": 0,
          "aria-valuemax": part === "middle" ? 100 : 2000,
          "aria-valuenow": Math.round((part === "middle" ? point.at : point[part]) * 100),
          "aria-valuetext":
            part === "middle"
              ? `at ${Math.round(point.at * 100)}%`
              : `${Math.round(point[part] * half * 100) / 100} wide`,
          onFocus: () => onChoose(i),
          onKeyDown: onKeyDown(i, part),
          onPointerDown: (e: React.PointerEvent) => {
            onChoose(i);
            begin(e, i, point, part);
          },
          cx: p.x,
          cy: p.y,
        });
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: width points are identified by position
          <g key={i}>
            <line className="ve-arm" x1={left.x} y1={left.y} x2={right.x} y2={right.y} />
            <circle className="wt-knob" {...knob("left", left)} r={4 * unit} />
            <circle className="wt-knob" {...knob("right", right)} r={4 * unit} />
            <circle className="wt-knob wt-middle" {...knob("middle", at)} r={4 * unit} />
          </g>
        );
      })}
    </g>
  );
}
