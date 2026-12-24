/** The handles of a transform or a crop. */
import { onPatch, type Point, type Rect } from "@rune/raster/settings";
import { type Cropping, type Transforming, usePhotoSession, useView } from "./session.ts";
import { changeFree, changeTransform, freeCorners } from "./transforming.ts";

type Move = (at: Point, e: PointerEvent) => void;

function useDrag() {
  const session = usePhotoSession();
  return (start: () => Move) => (e: React.PointerEvent<Element>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget;
    const stage = el.closest(".ph-stage") as HTMLElement;
    const at = (p: PointerEvent): Point => {
      const r = stage.getBoundingClientRect();
      const { view } = session.view.getState();
      return {
        x: (p.clientX - r.left - view.x) / view.zoom,
        y: (p.clientY - r.top - view.y) / view.zoom,
      };
    };
    const go = start();
    el.setPointerCapture(e.pointerId);
    const move = (p: Event) => go(at(p as PointerEvent), p as PointerEvent);
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };
}
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function ShapeHandles() {
  const t = useView((v) => v.transforming);
  const c = useView((v) => v.cropping);
  return (
    <svg className="ph-shape" aria-hidden>
      {t ? <TransformHandles t={t} /> : c ? <CropHandles c={c} /> : null}
    </svg>
  );
}

function TransformHandles({ t }: { t: Transforming }) {
  const session = usePhotoSession();
  const view = useView((v) => v.view);
  const drag = useDrag();
  const on = (p: Point): Point => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y });
  const line = (points: Point[]) => points.map((p) => `${on(p).x},${on(p).y}`).join(" ");
  const outline =
    t.mode === "warp"
      ? [
          [0, 0, 1, 0],
          [1, 0, 0, 1],
          [1, 1, -1, 0],
          [0, 1, 0, -1],
        ].flatMap(([u = 0, v = 0, du = 0, dv = 0]) =>
          Array.from({ length: 12 }, (_, i) =>
            onPatch(t.points, u + (du * i) / 12, v + (dv * i) / 12),
          ),
        )
      : t.points;
  const all = () => {
    let last: Point | null = null;
    const start = t;
    return (at: Point) => {
      last ??= at;
      const by = { x: at.x - last.x, y: at.y - last.y };
      if (start.mode === "free")
        changeFree(session, { cx: start.free.cx + by.x, cy: start.free.cy + by.y });
      else
        changeTransform(session, {
          ...start,
          points: start.points.map((p) => ({ x: p.x + by.x, y: p.y + by.y })),
        });
    };
  };
  const dot = (p: Point, key: string, start: () => Move, cursor: string) => (
    <rect
      key={key}
      className="ph-handle"
      data-handle={key}
      x={on(p).x - 4.5}
      y={on(p).y - 4.5}
      width={9}
      height={9}
      style={{ cursor }}
      onPointerDown={drag(start)}
    />
  );

  if (t.mode !== "free") {
    return (
      <>
        <polygon className="ph-outline" points={line(outline)} onPointerDown={drag(all)} />
        {t.mode === "warp"
          ? [1, 2]
              .flatMap((i) => [
                [0, 1, 2, 3].map((n) => t.points[i * 4 + n] as Point),
                [0, 1, 2, 3].map((n) => t.points[n * 4 + i] as Point),
              ])
              // biome-ignore lint/suspicious/noArrayIndexKey: always the same four lines
              .map((ps, i) => <polyline key={i} className="ph-grid" points={line(ps)} />)
          : null}
        {t.points.map((p, i) =>
          dot(
            p,
            `p${i}`,
            () => (at) => {
              const now = session.view.getState().transforming;
              if (!now) return;
              changeTransform(session, {
                ...now,
                points: now.points.map((q, n) => (n === i ? at : q)),
              });
            },
            "move",
          ),
        )}
      </>
    );
  }

  const { from, free } = t;
  const [a, b, c, d] = freeCorners(from, free) as [Point, Point, Point, Point];
  const angle = (free.angle * Math.PI) / 180;
  /** Which way a handle pulls, from the middle: -1, 0 or 1 across and down. */
  const pull = (hx: number, hy: number) => () => {
    const w = from.width;
    const h = from.height;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const hold = {
      x: free.cx - ((hx * w * free.sx) / 2) * cos + ((hy * h * free.sy) / 2) * sin,
      y: free.cy - ((hx * w * free.sx) / 2) * sin - ((hy * h * free.sy) / 2) * cos,
    };
    return (at: Point, e: PointerEvent) => {
      // Alt keeps the middle in place, otherwise the other side stays.
      const o = e.altKey ? { x: free.cx, y: free.cy } : hold;
      const k = e.altKey ? 2 : 1;
      const u = ((at.x - o.x) * cos + (at.y - o.y) * sin) * k;
      const v = ((at.y - o.y) * cos - (at.x - o.x) * sin) * k;
      let sx = hx ? (u * hx) / w : free.sx;
      let sy = hy ? (v * hy) / h : free.sy;
      if (hx && hy && !e.shiftKey) {
        // Corners keep the proportions; Shift lets go of them.
        const s = (sx / free.sx + sy / free.sy) / 2;
        sx = free.sx * s;
        sy = free.sy * s;
      }
      const least = 1 / Math.max(w, h);
      if (Math.abs(sx) < least || Math.abs(sy) < least) return;
      const mx = (hx * w * sx) / 2;
      const my = (hy * h * sy) / 2;
      changeFree(session, {
        sx,
        sy,
        cx: e.altKey ? free.cx : hold.x + mx * cos - my * sin,
        cy: e.altKey ? free.cy : hold.y + mx * sin + my * cos,
      });
    };
  };
  const top = middle(a, b);
  const up = { x: Math.sin(angle), y: -Math.cos(angle) };
  const reach = (24 / view.zoom) * Math.sign(free.sy);
  const knob = { x: top.x + up.x * reach, y: top.y + up.y * reach };
  return (
    <>
      <polygon className="ph-outline" points={line([a, b, c, d])} onPointerDown={drag(all)} />
      <line className="ph-grid" x1={on(top).x} y1={on(top).y} x2={on(knob).x} y2={on(knob).y} />
      <circle
        className="ph-handle"
        data-handle="turn"
        cx={on(knob).x}
        cy={on(knob).y}
        r={5.5}
        style={{ cursor: "grab" }}
        onPointerDown={drag(() => (at, e) => {
          const to = (Math.atan2(at.y - free.cy, at.x - free.cx) * 180) / Math.PI + 90;
          const flipped = free.sy < 0 ? to + 180 : to;
          const next = e.shiftKey ? Math.round(flipped / 15) * 15 : Math.round(flipped * 10) / 10;
          changeFree(session, { angle: ((next + 540) % 360) - 180 });
        })}
      />
      {dot(a, "nw", pull(-1, -1), "nwse-resize")}
      {dot(b, "ne", pull(1, -1), "nesw-resize")}
      {dot(c, "se", pull(1, 1), "nwse-resize")}
      {dot(d, "sw", pull(-1, 1), "nesw-resize")}
      {dot(top, "n", pull(0, -1), "ns-resize")}
      {dot(middle(b, c), "e", pull(1, 0), "ew-resize")}
      {dot(middle(d, c), "s", pull(0, 1), "ns-resize")}
      {dot(middle(a, d), "w", pull(-1, 0), "ew-resize")}
    </>
  );
}

function CropHandles({ c }: { c: Cropping }) {
  const session = usePhotoSession();
  const view = useView((v) => v.view);
  const size = useView((v) => v.size);
  const ratio = useView((v) => v.options.ratio);
  const drag = useDrag();
  const { rect: r, angle } = c;
  const set = (rect: Rect) => session.view.setState({ cropping: { rect, angle } });
  // The picture will be turned; until then the frame is shown turned the other way.
  const turn = (-angle * Math.PI) / 180;
  const mx = r.x + r.width / 2;
  const my = r.y + r.height / 2;
  const local = (p: Point): Point => ({
    x: mx + (p.x - mx) * Math.cos(turn) + (p.y - my) * Math.sin(turn),
    y: my + (p.y - my) * Math.cos(turn) - (p.x - mx) * Math.sin(turn),
  });
  const world = (p: Point): Point => ({
    x: mx + (p.x - mx) * Math.cos(turn) - (p.y - my) * Math.sin(turn),
    y: my + (p.y - my) * Math.cos(turn) + (p.x - mx) * Math.sin(turn),
  });
  /** `next` is meant in the frame's own directions; its middle has to be turned back. */
  const place = (next: Rect) => {
    const m = world({ x: next.x + next.width / 2, y: next.y + next.height / 2 });
    set({ ...next, x: Math.round(m.x - next.width / 2), y: Math.round(m.y - next.height / 2) });
  };
  const pull = (hx: number, hy: number) => () => (at: Point, e: PointerEvent) => {
    const p = local(at);
    const right = r.x + r.width;
    const bottom = r.y + r.height;
    let w = hx ? Math.max(1, Math.round(hx > 0 ? p.x - r.x : right - p.x)) : r.width;
    let h = hy ? Math.max(1, Math.round(hy > 0 ? p.y - r.y : bottom - p.y)) : r.height;
    const keep = ratio ?? (e.shiftKey ? r.width / r.height : null);
    if (keep) {
      if (hx && (!hy || w / h > keep)) h = Math.max(1, Math.round(w / keep));
      else w = Math.max(1, Math.round(h * keep));
    }
    place({ x: hx < 0 ? right - w : r.x, y: hy < 0 ? bottom - h : r.y, width: w, height: h });
  };
  const x = r.x * view.zoom + view.x;
  const y = r.y * view.zoom + view.y;
  const w = r.width * view.zoom;
  const h = r.height * view.zoom;
  const dot = (hx: number, hy: number, key: string, cursor: string) => (
    <rect
      className="ph-handle"
      data-handle={key}
      x={x + ((hx + 1) / 2) * w - 5}
      y={y + ((hy + 1) / 2) * h - 5}
      width={10}
      height={10}
      style={{ cursor }}
      onPointerDown={drag(pull(hx, hy))}
    />
  );
  const spin = `rotate(${-angle} ${x + w / 2} ${y + h / 2})`;
  return (
    <>
      <defs>
        <mask id="ph-crop-hole">
          <rect width={size.width} height={size.height} fill="white" />
          <rect x={x} y={y} width={w} height={h} fill="black" transform={spin} />
        </mask>
      </defs>
      <rect
        className="ph-shade"
        width={size.width}
        height={size.height}
        mask="url(#ph-crop-hole)"
      />
      <g transform={spin}>
        <rect
          className="ph-outline"
          x={x}
          y={y}
          width={w}
          height={h}
          onPointerDown={drag(() => {
            let last: Point | null = null;
            return (at) => {
              last ??= at;
              set({
                ...r,
                x: Math.round(r.x + at.x - last.x),
                y: Math.round(r.y + at.y - last.y),
              });
            };
          })}
        />
        {[1, 2].map((i) => (
          <g key={i} className="ph-grid">
            <line x1={x + (w * i) / 3} x2={x + (w * i) / 3} y1={y} y2={y + h} />
            <line y1={y + (h * i) / 3} y2={y + (h * i) / 3} x1={x} x2={x + w} />
          </g>
        ))}
        {dot(-1, -1, "nw", "nwse-resize")}
        {dot(1, -1, "ne", "nesw-resize")}
        {dot(1, 1, "se", "nwse-resize")}
        {dot(-1, 1, "sw", "nesw-resize")}
        {dot(0, -1, "n", "ns-resize")}
        {dot(1, 0, "e", "ew-resize")}
        {dot(0, 1, "s", "ns-resize")}
        {dot(-1, 0, "w", "ew-resize")}
      </g>
    </>
  );
}
