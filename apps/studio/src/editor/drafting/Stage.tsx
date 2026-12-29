/**
 * The drawing surface. The drawing itself and what moves with the pointer are two canvases, so that
 * pointing at something does not redraw a plan with thousands of lines.
 */
import type { DraftEntity, Drafting, DraftLayer } from "@rune/document";
import {
  type Box,
  type Change,
  dist,
  MM,
  movedEntity,
  type P,
  pictureOf,
  polar,
  type Snap,
  type SnapKind,
  withSeeds,
} from "@rune/drafting";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { TouchBar } from "../../touch/TouchBar.tsx";
import { useTouchSurface } from "../../touch/use-surface.ts";
import { dragged, type Grip, gripsOf, isPlaced } from "./grips.ts";
import { paintDrawing, paintGrid, paintPicture } from "./paint.ts";
import { entitiesIn, entityAt } from "./select.ts";
import type { DraftSession } from "./session.ts";
import type { ToolId } from "./tool-list.ts";
import {
  type Context,
  DRAW_TOOLS,
  type Preview,
  type Spot,
  type Step,
  type Work,
} from "./tools.ts";
import { fitted, gridStep, type Size, toDrawing, toScreen, type View, zoomed } from "./view.ts";

/** Pixels around the pointer in which points are caught. */
const REACH = 11;
const SNAP_NAMES: Record<SnapKind, string> = {
  end: "End",
  crossing: "Crossing",
  centre: "Centre",
  mid: "Middle",
  quarter: "Quarter",
  tangent: "Tangent",
  perpendicular: "Square to",
  on: "On line",
  grid: "",
};

export interface StageApi {
  fit(): void;
  zoom(by: number): void;
  focus(): void;
  /** Uses the pointer's place, or the middle of the stage, with what was typed. */
  enter(): void;
  /** Moves the pointer with the keyboard, in pixels. */
  point(way: P, by: number): void;
  /** The pointer was moved by keyboard since the last point. */
  placed(): boolean;
}

interface Drag {
  kind: "pan" | "frame" | "move" | "grip";
  /** Where it began, on screen and in the drawing. */
  s0: P;
  p0: P;
  view?: View;
  grip?: string;
  id?: string;
  moved?: boolean;
  change?: Change;
}

interface Props {
  session: DraftSession;
  tool: ToolId;
  work: Work;
  context: Context;
  selected: string[];
  snaps: ReadonlySet<SnapKind>;
  grid: boolean;
  drafting: Drafting;
  /** Background of the project, on which the drawing will stand. */
  ground: string;
  name: string;
  api: (api: StageApi | null) => void;
  undo: () => void;
  redo: () => void;
  onStep: (step: Step) => void;
  onSelect: (ids: string[]) => void;
  onLive: (live: Record<string, number>, why: string | null) => void;
  onZoom: (zoom: number) => void;
  onEdit: (id: string) => void;
  onKey: (e: ReactKeyboardEvent) => void;
}

const css = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name).trim();

const isDrawTool = (t: ToolId): t is keyof typeof DRAW_TOOLS => t !== "select" && t !== "hand";

export function Stage(props: Props) {
  const box = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const view = useRef<View | null>(null);
  const size = useRef<Size>({ w: 0, h: 0 });
  const pointer = useRef<{ s: P; shift: boolean; alt: boolean } | null>(null);
  const drag = useRef<Drag | null>(null);
  const space = useRef(false);
  const byKeys = useRef(false);
  const frame = useRef(0);
  const dirty = useRef(true);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [panning, setPanning] = useState(false);

  /** The exact place meant by the pointer, after snapping, Shift and typed values. */
  const spotAt = useCallback(
    (s: P, shift: boolean, alt: boolean, without?: ReadonlySet<string>) => {
      const { session, tool, work, context, snaps, grid } = latest.current;
      const v = view.current as View;
      const p = toDrawing(v, size.current, s);
      const reach = REACH / v.zoom;
      const def = isDrawTool(tool) ? DRAW_TOOLS[tool] : null;
      if (def?.picks === "shape" && !(tool === "offset" && work.spots.length)) {
        const hit = session.snapper.pick(p, reach);
        const poly = hit && session.stored.entities[hit.id]?.type === "polyline";
        const spot: Spot = {
          p: hit?.p ?? p,
          anchor: { p: [p[0], p[1]] },
          kind: null,
          ...(hit && { side: { e: hit.id, ...(poly && { s: hit.s }) } }),
        };
        return { spot, snap: null };
      }
      const from = work.spots.at(-1)?.p ?? null;
      const step = gridStep(
        v.zoom,
        MM[session.stored.unit],
        ["in", "ft"].includes(session.stored.unit),
      );
      let snap: Snap | null = alt
        ? null
        : session.snapper.snap(p, {
            reach,
            kinds: snaps,
            from,
            grid: grid ? step : 0,
            ...(without && { without }),
          });
      // The outline being drawn is not stored yet, but its own points count.
      if (!alt && tool === "polyline") {
        const own = work.spots.find((x) => dist(x.p, p) <= reach);
        if (own) snap = { p: own.p, kind: "end", anchor: { p: [own.p[0], own.p[1]] } };
      }
      let spot: Spot = snap
        ? { p: snap.p, anchor: snap.anchor, kind: snap.kind, ...(snap.side && { side: snap.side }) }
        : { p, anchor: { p: [p[0], p[1]] }, kind: null };
      if (shift && from && tool !== "rect" && tool !== "circle") {
        const a =
          Math.round((Math.atan2(spot.p[1] - from[1], spot.p[0] - from[0]) * 180) / Math.PI / 15) *
          15;
        const d = polar(a);
        const along = Math.max(0, (spot.p[0] - from[0]) * d[0] + (spot.p[1] - from[1]) * d[1]);
        const at: P = [from[0] + d[0] * along, from[1] + d[1] * along];
        spot = { p: at, anchor: { p: [at[0], at[1]] }, kind: null };
      } else if (shift && from && tool === "rect") {
        const [dx, dy] = [spot.p[0] - from[0], spot.p[1] - from[1]];
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        const at: P = [from[0] + side * (dx < 0 ? -1 : 1), from[1] + side * (dy < 0 ? -1 : 1)];
        spot = { p: at, anchor: { p: [at[0], at[1]] }, kind: null };
      }
      const placed = def?.place?.(work, spot, context.typed) ?? spot;
      return { spot: placed, snap: placed === spot ? snap : null };
    },
    [],
  );

  const paint = useCallback(() => {
    frame.current = 0;
    const { session, tool, work, context, selected, grid, onLive } = latest.current;
    const [a, b] = [base.current, top.current];
    const v = view.current;
    if (!a || !b || !v || !size.current.w) return;
    const ratio = window.devicePixelRatio || 1;
    const s = size.current;
    // Where things are on screen, for browser tests.
    b.dataset.view = [v.at[0], v.at[1], v.zoom].join(" ");
    const d = session.book.drafting;
    if (dirty.current) {
      dirty.current = false;
      const ctx = a.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, s.w, s.h);
      if (grid) {
        paintGrid(
          ctx,
          v,
          s,
          gridStep(v.zoom, MM[d.unit], ["in", "ft"].includes(d.unit)),
          css(a, "--dr-grid"),
        );
      }
      a.dataset.shown = String(paintDrawing(ctx, v, s, session.book, new Set()));
    }
    const ctx = b.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, s.w, s.h);
    ctx.setLineDash([]);
    const accent = css(b, "--dr-accent");
    const paper = css(b, "--dr-paper");
    const perMm = v.zoom * d.scale;
    const layerOf = (id: string) =>
      d.layers.find((l) => l.id === id) ?? (d.layers[0] as DraftLayer);
    const highlight = (id: string) => {
      const e = d.entities[id];
      const page = session.book.pages.get(id);
      if (!e || !page) return;
      ctx.globalAlpha = e.type === "hatch" ? 0.4 : 1;
      paintPicture(ctx, v, s, d.scale, page.picture, layerOf(e.layer), {
        color: accent,
        perMm,
        least: 1.6,
      });
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
    };
    for (const id of selected.slice(0, 3000)) highlight(id);
    if (selected.length === 1 && !drag.current?.moved) {
      const e = d.entities[selected[0] as string];
      for (const g of e ? gripsOf(d, e) : []) {
        const [x, y] = toScreen(v, s, g.p);
        ctx.fillStyle = paper;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        if (g.whole) ctx.arc(x, y, 4, 0, Math.PI * 2);
        else ctx.rect(x - 3.5, y - 3.5, 7, 7);
        ctx.fill();
        ctx.stroke();
      }
    }
    // Typed values show their result without the pointer too.
    const now =
      pointer.current ??
      (work.spots.length ? { s: [s.w / 2, s.h / 2] as P, shift: false, alt: false } : null);
    const act = drag.current;
    if (act?.kind === "frame" && act.moved && now) {
      const [x0, y0] = act.s0;
      const [x1, y1] = now.s;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.setLineDash(x1 < x0 ? [5, 4] : []);
      ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.setLineDash([]);
    }
    let words: typeof tip = null;
    if (isDrawTool(tool) && now && !act) {
      const { spot, snap } = spotAt(now.s, now.shift, now.alt);
      const def = DRAW_TOOLS[tool];
      const result: Preview = def.preview(context, work, spot);
      onLive(def.live?.(work, spot) ?? {}, result.why ?? null);
      const fresh = result.show[0]?.id === "e_preview";
      if (result.hide?.length) {
        // What a cut would leave stands out, what it takes away fades.
        ctx.strokeStyle = paper;
        for (const id of result.hide) {
          const e = d.entities[id];
          const page = session.book.pages.get(id);
          if (!e || !page) continue;
          ctx.globalAlpha = 0.8;
          paintPicture(ctx, v, s, d.scale, page.picture, layerOf(e.layer), {
            color: paper,
            perMm,
            least: 2.4,
          });
          ctx.globalAlpha = 1;
        }
      }
      const entities = { ...d.entities };
      for (const e of result.show) entities[e.id] = e;
      for (const e of result.show) {
        const pic = pictureOf({ ...d, entities }, e);
        const layer = layerOf(e.layer);
        const color = fresh && layer.color !== paper ? layer.color : accent;
        paintPicture(ctx, v, s, d.scale, pic, layer, { color, perMm, least: 1.4 });
        ctx.setLineDash([]);
        if (pic.label && e.type === "dimension") {
          const [x, y] = now.s;
          words = { x, y, text: pic.label };
        }
      }
      if (def.picks === "shape" && spot.side && !result.show.length) highlight(spot.side.e);
      for (const x of work.spots)
        if (def.picks !== "shape") cross(ctx, toScreen(v, s, x.p), accent);
      if (snap && snap.kind !== "grid") {
        const at = toScreen(v, s, snap.p);
        snapSign(ctx, at, snap.kind, accent);
        words ??= { x: at[0], y: at[1], text: SNAP_NAMES[snap.kind] };
      } else if (snap || def.picks !== "shape") cross(ctx, toScreen(v, s, spot.p), accent);
      b.dataset.snap = snap?.kind ?? "";
    } else if (act?.kind === "grip" && act.moved && now) {
      const id = act.id as string;
      const pic = session.book.pages.get(id)?.picture;
      if (pic?.label) words = { x: now.s[0], y: now.s[1], text: pic.label };
    }
    setTip((old) =>
      old?.text === words?.text && old?.x === words?.x && old?.y === words?.y ? old : words,
    );
  }, [spotAt]);

  const schedule = useCallback(
    (all = false) => {
      if (all) dirty.current = true;
      frame.current ||= requestAnimationFrame(paint);
    },
    [paint],
  );
  const setView = useCallback(
    (v: View) => {
      view.current = v;
      latest.current.onZoom(v.zoom);
      schedule(true);
    },
    [schedule],
  );

  useLayoutEffect(() => {
    const el = box.current as HTMLDivElement;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const before = size.current;
      size.current = { w: r.width, h: r.height };
      const ratio = window.devicePixelRatio || 1;
      for (const c of [base.current, top.current]) {
        if (!c) continue;
        c.width = Math.round(r.width * ratio);
        c.height = Math.round(r.height * ratio);
      }
      const { book } = latest.current.session;
      if (!view.current || before.w === 0)
        setView(fitted(book.box(), size.current, book.drafting.scale));
      else schedule(true);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    measure();
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame.current);
      // A dropped frame must not count as one that is still to come, or nothing is drawn again.
      frame.current = 0;
    };
  }, [schedule, setView]);

  // A wheel listener of React is passive and could not keep the page from scrolling.
  useEffect(() => {
    const el = box.current as HTMLDivElement;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      if (!v) return;
      const r = el.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.shiftKey && !e.ctrlKey) {
        const by = (e.deltaX || e.deltaY) * unit;
        return setView({ ...v, at: [v.at[0] + by / v.zoom, v.at[1]] });
      }
      const by = Math.exp(
        (-Math.max(-120, Math.min(120, e.deltaY * unit)) / 120) * (e.ctrlKey ? 0.5 : 0.22),
      );
      setView(zoomed(v, size.current, [e.clientX - r.left, e.clientY - r.top], by));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [setView]);

  const { api, session, tool, work, selected, drafting, grid, context } = props;
  useEffect(() => {
    api({
      fit: () =>
        setView(
          fitted(
            latest.current.session.book.box(),
            size.current,
            latest.current.session.book.drafting.scale,
          ),
        ),
      zoom: (by) =>
        view.current &&
        setView(zoomed(view.current, size.current, [size.current.w / 2, size.current.h / 2], by)),
      focus: () => top.current?.focus(),
      enter: () => {
        const { tool: t, work: w, context: c, onStep } = latest.current;
        if (!isDrawTool(t)) return;
        const at = pointer.current ?? {
          s: [size.current.w / 2, size.current.h / 2] as P,
          shift: false,
          alt: false,
        };
        byKeys.current = false;
        onStep(DRAW_TOOLS[t].click(c, w, spotAt(at.s, at.shift, at.alt).spot));
      },
      placed: () => byKeys.current,
      point: (way, by) => {
        const { w, h } = size.current;
        const s = pointer.current?.s ?? [w / 2, h / 2];
        const held = (n: number, most: number) => Math.min(most, Math.max(0, n));
        byKeys.current = true;
        pointer.current = {
          s: [held(s[0] + way[0] * by, w), held(s[1] - way[1] * by, h)],
          shift: false,
          alt: false,
        };
        schedule();
      },
    });
    return () => api(null);
  }, [api, schedule, setView, spotAt]);
  useEffect(() => {
    session.onChange = () => schedule(true);
    return () => {
      session.onChange = () => {};
    };
  }, [session, schedule]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what the pictures depend on
  useEffect(() => schedule(true), [drafting, grid, schedule]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what the pictures depend on
  useEffect(() => schedule(), [tool, work, selected, context, schedule]);

  const drawnFrom = useRef<P | null>(null);
  const heldView = useRef<View | null>(null);
  useTouchSurface(box, {
    view: {
      start: () => {
        heldView.current = view.current;
      },
      move: ({ k, from, at }) => {
        const was = heldView.current;
        if (!was) return;
        const r = (box.current as HTMLDivElement).getBoundingClientRect();
        const v = zoomed(was, size.current, [from.x - r.left, from.y - r.top], k);
        setView({
          ...v,
          at: [v.at[0] - (at.x - from.x) / v.zoom, v.at[1] + (at.y - from.y) / v.zoom],
        });
      },
    },
    undo: props.undo,
    redo: props.redo,
  });

  const place = (e: ReactPointerEvent): P => {
    const r = (box.current as HTMLDivElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  /** Twice as far for a finger as for a mouse. */
  const gripAt = (s: P, reach = 8): Grip | null => {
    const d = session.stored;
    const e = selected.length === 1 ? d.entities[selected[0] as string] : undefined;
    const v = view.current as View;
    if (!e || d.layers.find((l) => l.id === e.layer)?.locked) return null;
    return gripsOf(d, e).find((g) => dist(toScreen(v, size.current, g.p), s) <= reach) ?? null;
  };

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const s = place(e);
    const v = view.current as View;
    const p0 = toDrawing(v, size.current, s);
    e.currentTarget.focus();
    if (e.button === 1 || (e.button === 0 && (space.current || tool === "hand"))) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { kind: "pan", s0: s, p0, view: v };
      setPanning(true);
      return;
    }
    if (e.button !== 0) return;
    pointer.current = { s, shift: e.shiftKey, alt: e.altKey };
    const finger = e.pointerType === "touch";
    if (isDrawTool(tool)) {
      drawnFrom.current = finger ? s : null;
      props.onStep(DRAW_TOOLS[tool].click(context, work, spotAt(s, e.shiftKey, e.altKey).spot));
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const grip = gripAt(s, finger ? 20 : 8);
    if (grip && !grip.whole) {
      drag.current = { kind: "grip", s0: s, p0: grip.p, grip: grip.id, id: selected[0] as string };
      return;
    }
    const hit = grip
      ? (selected[0] as string)
      : entityAt(session, p0, (REACH * (finger ? 1.6 : 0.7)) / v.zoom);
    if (!hit) {
      drag.current = { kind: "frame", s0: s, p0 };
      return;
    }
    if (e.shiftKey) {
      props.onSelect(
        selected.includes(hit) ? selected.filter((x) => x !== hit) : [...selected, hit],
      );
      return;
    }
    if (!selected.includes(hit)) props.onSelect([hit]);
    const entity = session.stored.entities[hit] as DraftEntity;
    const alone = !selected.includes(hit) || selected.length === 1;
    drag.current =
      alone && isPlaced(entity)
        ? { kind: "grip", s0: s, p0, grip: "off", id: hit }
        : { kind: "move", s0: s, p0: grip ? grip.p : startOf(p0, s, e.altKey), id: hit };
  };
  /** A shape taken near one of its points is moved by that point. */
  const startOf = (p0: P, s: P, alt: boolean): P => {
    const { snap } = spotAt(s, false, alt);
    return snap && snap.kind !== "grid" && snap.kind !== "on" ? snap.p : p0;
  };

  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const s = place(e);
    pointer.current = { s, shift: e.shiftKey, alt: e.altKey };
    byKeys.current = false;
    const act = drag.current;
    if (!act) {
      if (tool === "select") {
        e.currentTarget.style.cursor = gripAt(s) ? "move" : "";
        return;
      }
      return schedule();
    }
    if (act.kind === "pan") {
      const v = act.view as View;
      return setView({
        ...v,
        at: [v.at[0] - (s[0] - act.s0[0]) / v.zoom, v.at[1] + (s[1] - act.s0[1]) / v.zoom],
      });
    }
    if (!act.moved && dist(s, act.s0) < 4) return;
    act.moved = true;
    if (act.kind === "frame") return schedule();
    const d = session.stored;
    const entity = d.entities[act.id as string];
    if (!entity) return;
    const ids = act.kind === "move" ? selectedNow() : [act.id as string];
    const locks = new Set(d.layers.filter((l) => l.locked).map((l) => l.id));
    const free = isPlaced(entity) && act.kind === "grip";
    let { p } = spotAt(s, false, e.altKey || free, new Set(ids)).spot;
    if (e.shiftKey) {
      p =
        Math.abs(p[0] - act.p0[0]) > Math.abs(p[1] - act.p0[1])
          ? [p[0], act.p0[1]]
          : [act.p0[0], p[1]];
    }
    const by: P = [p[0] - act.p0[0], p[1] - act.p0[1]];
    const set =
      act.kind === "grip"
        ? [dragged(d, entity, act.grip as string, p, act.p0)]
        : [...ids, ...withSeeds(d.entities, new Set(ids))].flatMap((id) => {
            const x = d.entities[id];
            return x && !locks.has(x.layer) ? [movedEntity(x, { by })] : [];
          });
    act.change = { set, remove: [] };
    session.show(session.with(act.change));
  };
  const selectedNow = () => {
    const id = drag.current?.id as string;
    const { selected: list } = latest.current;
    return list.includes(id) ? list : [id];
  };
  const up = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const act = drag.current;
    drag.current = null;
    setPanning(false);
    const from = drawnFrom.current;
    drawnFrom.current = null;
    if (!act) {
      // Between two clicks a mouse shows the way; a finger draws from here to there.
      const s = place(e);
      if (from && isDrawTool(tool) && dist(from, s) > 12) {
        props.onStep(DRAW_TOOLS[tool].click(context, work, spotAt(s, e.shiftKey, e.altKey).spot));
      }
      return;
    }
    if (act.kind === "frame") {
      if (!act.moved) {
        if (!e.shiftKey) props.onSelect([]);
        return;
      }
      const s = place(e);
      const [a, b] = [act.p0, toDrawing(view.current as View, size.current, s)];
      const area: Box = {
        x0: Math.min(a[0], b[0]),
        y0: Math.min(a[1], b[1]),
        x1: Math.max(a[0], b[0]),
        y1: Math.max(a[1], b[1]),
      };
      const found = entitiesIn(session, area, s[0] < act.s0[0]);
      props.onSelect(e.shiftKey ? [...new Set([...selected, ...found])] : found);
    } else if (act.change) {
      session.commit(act.kind === "grip" ? "Change shape" : "Move", act.change);
    } else if (act.kind === "move" && selected.length > 1 && !e.shiftKey)
      props.onSelect([act.id as string]);
    schedule(true);
  };
  /** Escape in the middle of a drag puts everything back. */
  const cancelDrag = (): boolean => {
    drawnFrom.current = null;
    if (!drag.current) return false;
    drag.current = null;
    setPanning(false);
    session.show(session.stored);
    schedule(true);
    return true;
  };

  return (
    <div
      ref={box}
      className="dr-stage"
      data-panning={panning || undefined}
      style={{ "--dr-paper": props.ground } as React.CSSProperties}
    >
      <canvas ref={base} className="dr-canvas" aria-hidden />
      {/* biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: keys and points go to the drawing */}
      <canvas
        ref={top}
        className="dr-canvas"
        role="application"
        aria-label={props.name}
        aria-describedby="dr-status"
        tabIndex={0}
        data-tool={tool}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancelDrag}
        onPointerLeave={() => {
          if (drag.current) return;
          pointer.current = null;
          setTip(null);
          schedule();
        }}
        onDoubleClick={(e) => {
          if (isDrawTool(tool)) {
            const end = DRAW_TOOLS[tool].finish;
            if (end && tool === "polyline") props.onStep(end(context, work));
            return;
          }
          const r = e.currentTarget.getBoundingClientRect();
          const v = view.current as View;
          const id = entityAt(
            session,
            toDrawing(v, size.current, [e.clientX - r.left, e.clientY - r.top]),
            REACH / v.zoom,
          );
          if (id) props.onEdit(id);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const end = isDrawTool(tool) ? DRAW_TOOLS[tool].finish : undefined;
          if (end) props.onStep(end(context, work));
        }}
        onKeyDown={(e) => {
          if (e.key === " ") {
            e.preventDefault();
            space.current = true;
            return;
          }
          if (e.key === "Escape" && cancelDrag()) return e.stopPropagation();
          if (e.key === "Shift" && pointer.current) {
            pointer.current.shift = true;
            schedule();
          }
          props.onKey(e);
        }}
        onKeyUp={(e) => {
          if (e.key === " ") space.current = false;
          if (e.key === "Shift" && pointer.current) {
            pointer.current.shift = false;
            schedule();
          }
        }}
        onBlur={() => {
          space.current = false;
        }}
      />
      {tip?.text ? (
        <span className="dr-tip" style={{ left: tip.x, top: tip.y }} aria-hidden>
          {tip.text}
        </span>
      ) : null}
      <TouchBar />
    </div>
  );
}

function cross(ctx: CanvasRenderingContext2D, [x, y]: P, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x - 5, y);
  ctx.lineTo(x + 5, y);
  ctx.moveTo(x, y - 5);
  ctx.lineTo(x, y + 5);
  ctx.stroke();
}
/** The usual signs: a square for ends, a triangle for middles, a circle for centres. */
function snapSign(ctx: CanvasRenderingContext2D, [x, y]: P, kind: SnapKind, color: string) {
  const r = 6;
  const lines = (...pts: [number, number][]) => {
    for (const [i, [a, b]] of pts.entries()) ctx[i ? "lineTo" : "moveTo"](x + a * r, y + b * r);
  };
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.75;
  ctx.lineCap = "round";
  ctx.setLineDash([]);
  ctx.beginPath();
  if (kind === "end") ctx.rect(x - r, y - r, 2 * r, 2 * r);
  else if (kind === "mid") lines([-1.1, 0.9], [1.1, 0.9], [0, -1], [-1.1, 0.9]);
  else if (kind === "centre") ctx.arc(x, y, r, 0, Math.PI * 2);
  else if (kind === "quarter") lines([0, -1.2], [1.2, 0], [0, 1.2], [-1.2, 0], [0, -1.2]);
  else if (kind === "crossing") {
    lines([-1, -1], [1, 1]);
    lines([1, -1], [-1, 1]);
  } else if (kind === "tangent") {
    ctx.arc(x, y + 1, r * 0.8, 0, Math.PI * 2);
    lines([-1.2, -0.7], [1.2, -0.7]);
  } else if (kind === "perpendicular") {
    lines([-1, -1], [-1, 1], [1, 1]);
    lines([-1, 0], [0, 0], [0, 1]);
  } else {
    lines([-1, -1], [1, -1], [-1, 1], [1, 1], [-1, -1]);
  }
  ctx.stroke();
}
