import { EASINGS, type EasingName, snapToFrame, transitionSpans } from "@rune/motion";
import { ChartSpline, Magnet, Maximize, Minus, Pause, Play, Plus, Repeat } from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button as RacButton } from "react-aria-components";
import { useTouchSurface } from "../touch/use-surface.ts";
import { IconButton, Menu, MenuItem } from "../ui/primitives.tsx";
import * as act from "./actions.ts";
import { CurveEditor } from "./CurveEditor.tsx";
import { useComposition, useSession, useView } from "./context.tsx";
import { eventTimes, groupKeys, moveKeys, moveLayers, trimLayers } from "./edits.ts";
import { CutBar } from "./film/CutBar.tsx";
import { cut } from "./film/cut.ts";
import { stepName } from "./film/cut-actions.ts";
import { EntryMarks } from "./film/entry-marks.tsx";
import { RecordButton } from "./film/RecordButton.tsx";
import { TransitionMark } from "./film/TransitionMark.tsx";
import { drag, isFree } from "./gesture.ts";
import { LayerHead } from "./LayerRow.tsx";
import { layersTopDown, type Prop, propAt } from "./properties.ts";
import type { Session } from "./session.ts";
import { type Axis, type KeyHandlers, KeyTrack, LayerBar } from "./TrackRow.tsx";
import {
  clampLeft,
  fitPps,
  keysBetween,
  parseTimecode,
  snapTime,
  ticks,
  timecode,
  toTime,
  toX,
  visibleRange,
  zoomAt,
} from "./timeline-math.ts";
import { buildRows, dropIndex, propName, type Row } from "./timeline-rows.ts";
import { KeyNav, PropValue, Stopwatch } from "./ValueFields.tsx";
import type { KeyRef } from "./view-store.ts";

const coarse = () => globalThis.matchMedia?.("(pointer: coarse)").matches ?? false;

function PropHead({ row }: { row: Extract<Row, { kind: "prop" }> }) {
  const session = useSession();
  const { layer, prop } = row;
  const active = useView((s) =>
    s.props.some((p) => p.layerId === layer.id && p.path === prop.path),
  );
  const name = propName(prop);
  return (
    <div className="tl-head tl-head-prop" data-selected={active || undefined}>
      <Stopwatch layerId={layer.id} prop={prop} />
      <button
        type="button"
        className="tl-prop-name"
        aria-pressed={active}
        title={name}
        onClick={(e) => {
          const view = session.view.getState();
          const ref = { layerId: layer.id, path: prop.path };
          if (!view.layers.includes(layer.id)) view.selectLayers([layer.id]);
          view.set({
            keys: [],
            props: e.ctrlKey || e.metaKey ? [...view.props, ref] : [ref],
          });
        }}
      >
        {name}
      </button>
      <span className="tl-value">
        <PropValue layerId={layer.id} prop={prop} />
      </span>
      <KeyNav layerId={layer.id} prop={prop} />
    </div>
  );
}

/** The playhead follows the clock without redrawing anything. */
function Playhead({ axis, className }: { axis: Axis; className: string }) {
  const session = useSession();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = (time: number) => {
      const el = ref.current;
      if (!el) return;
      const x = toX(time, axis.left, axis.pps);
      el.style.transform = `translateX(${x}px)`;
      el.style.visibility = x < -1 || x > axis.width + 1 ? "hidden" : "";
    };
    place(session.view.getState().time);
    return session.view.subscribe((s, old) => {
      if (s.time !== old.time) place(s.time);
    });
  }, [session, axis]);
  return <div ref={ref} className={className} data-testid="playhead" aria-hidden />;
}

function TimeField({ fps }: { fps: number }) {
  const session = useSession();
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const show = (time: number, force = false) => {
      const el = ref.current;
      if (el && (force || el.ownerDocument.activeElement !== el)) el.value = timecode(time, fps);
    };
    show(session.view.getState().time, true);
    return session.view.subscribe((s, old) => {
      if (s.time !== old.time) show(s.time);
    });
  }, [session, fps]);
  return (
    <input
      ref={ref}
      className="input tl-time"
      aria-label="Current time"
      spellCheck={false}
      autoComplete="off"
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.preventDefault();
          e.currentTarget.value = timecode(session.view.getState().time, fps);
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const t = parseTimecode(e.target.value, fps);
        if (t !== null) act.seek(session, t);
        e.target.value = timecode(session.view.getState().time, fps);
      }}
    />
  );
}

const rowsNow = (session: Session) => {
  const { open, objects } = session.view.getState();
  return buildRows(session.comp(), open, objects);
};

export function Timeline() {
  const session = useSession();
  const { comp } = useComposition();
  const open = useView((s) => s.open);
  const objects = useView((s) => s.objects);
  const layers = useView((s) => s.layers);
  const keys = useView((s) => s.keys);
  const graph = useView((s) => s.graph);
  const playing = useView((s) => s.playing);
  const loop = useView((s) => s.loop);
  const work = useView((s) => s.work);
  const zoomPps = useView((s) => s.pps);
  const viewLeft = useView((s) => s.left);
  const cutTool = useView((s) => s.cut);
  const cutEdge = useView((s) => s.cutEdge);
  const [snap, setSnap] = useState(true);
  const [size, setSize] = useState({ width: 1200, height: 240 });
  const [scroll, setScroll] = useState(0);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null,
  );
  const [drop, setDrop] = useState<number | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [rowHeight] = useState(() => (coarse() ? 44 : 26));

  useEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([entry]) => {
      const r = entry?.contentRect;
      if (r) setSize({ width: r.width, height: r.height });
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const narrow = size.width < 700;
  const headWidth = Math.round(
    narrow
      ? Math.min(size.width < 500 ? 176 : 230, size.width * 0.58)
      : Math.min(640, Math.max(330, size.width * 0.34)),
  );
  const columns = headWidth >= 520;
  const width = Math.max(40, size.width - headWidth);
  const fit = fitPps(width, comp.duration);
  const pps = zoomPps ? Math.max(fit, zoomPps) : fit;
  const left = clampLeft(viewLeft, pps, { width, duration: comp.duration });
  const axis = useMemo<Axis>(() => ({ left, pps, width }), [left, pps, width]);
  const latest = useRef({ axis, headWidth, snap });
  latest.current = { axis, headWidth, snap };

  const transitions = useMemo(() => transitionSpans(comp), [comp]);
  const rows = useMemo(() => buildRows(comp, open, objects), [comp, open, objects]);
  const [first, last] = visibleRange(scroll, size.height, rowHeight, rows.length);

  const zoom = useCallback(
    (factor: number, x?: number) => {
      const view = session.view.getState();
      const now = latest.current.axis;
      const at = x ?? Math.min(now.width, Math.max(0, toX(view.time, now.left, now.pps)));
      view.set(
        zoomAt(now, at, factor, {
          width: now.width,
          duration: session.comp().duration,
          fps: session.comp().fps,
        }),
      );
    },
    [session],
  );

  useEffect(() => {
    const onZoom = (e: Event) => {
      const action = (e as CustomEvent).detail;
      if (action === "fit") session.view.getState().set({ pps: 0, left: 0 });
      else zoom(action === "zoomIn" ? 1.5 : 1 / 1.5);
    };
    window.addEventListener("rune:timeline-zoom", onZoom);
    return () => window.removeEventListener("rune:timeline-zoom", onZoom);
  }, [session, zoom]);

  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const x = e.clientX - el.getBoundingClientRect().left - latest.current.headWidth;
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        zoom(Math.exp(-e.deltaY * 0.002), Math.max(0, x));
      } else if (x >= 0 && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
        e.preventDefault();
        const now = latest.current.axis;
        const by = (e.shiftKey ? e.deltaY || e.deltaX : e.deltaX) / now.pps;
        session.view.getState().set({
          left: clampLeft(now.left + by, now.pps, {
            width: now.width,
            duration: session.comp().duration,
          }),
        });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [session, zoom]);

  /** Two fingers move and stretch the time; over the names one finger scrolls, as in any list. */
  const held = useRef({ left: 0, pps: 1, top: 0 });
  useTouchSurface(body, {
    view: {
      start() {
        held.current = { ...latest.current.axis, top: list.current?.scrollTop ?? 0 };
      },
      move({ k, from, at }) {
        const { left, pps, top } = held.current;
        const limits = { width, duration: comp.duration, fps: comp.fps };
        const next = zoomAt({ left, pps }, trackX(from.x), k, limits);
        const moved = next.left - (at.x - from.x) / next.pps;
        session.view.getState().set({
          pps: next.pps <= fit * 1.001 ? 0 : next.pps,
          left: clampLeft(moved, next.pps, limits),
        });
        if (list.current) list.current.scrollTop = top - (at.y - from.y);
      },
    },
    undo: () => session.editor.getState().undo(),
    redo: () => session.editor.getState().redo(),
    own: (target) => !target.closest(".tl-track, .tl-ruler"),
    grips: ".tl-key, .tl-clip[data-selected] > .tl-trim",
    points: ".tl-key",
  });

  // While playing zoomed in, the view turns the page with the playhead.
  useEffect(
    () =>
      session.view.subscribe((s, old) => {
        if (s.time === old.time) return;
        const now = latest.current.axis;
        const x = toX(s.time, now.left, now.pps);
        if (x >= 0 && x <= now.width - 4) return;
        const next = clampLeft(s.time - (x < 0 ? (now.width * 0.9) / now.pps : 0), now.pps, {
          width: now.width,
          duration: session.comp().duration,
        });
        if (Math.abs(next - now.left) > 1e-6) s.set({ left: next });
      }),
    [session],
  );

  /** x in the track area for a pointer position. */
  const trackX = (clientX: number) =>
    clientX - (body.current?.getBoundingClientRect().left ?? 0) - latest.current.headWidth;

  const snapPoints = (skipLayers: readonly string[] = [], skipKeys: readonly KeyRef[] = []) => {
    const now = session.comp();
    const all = layersTopDown(now).filter((l) => !skipLayers.includes(l.id));
    const times = [...eventTimes(all), 0, now.duration, session.view.getState().time];
    const own = new Set(skipKeys.map((k) => Math.round(k.t * 1e4)));
    return skipKeys.length ? times.filter((t) => !own.has(Math.round(t * 1e4))) : times;
  };

  // ── ruler and playhead ──────────────────────────────────────────────────────
  const scrub = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    session.view.getState().play(false);
    const times = snapPoints();
    const to = (ev: { clientX: number; shiftKey: boolean }) => {
      const now = latest.current.axis;
      const t = toTime(trackX(ev.clientX), now.left, now.pps);
      act.seek(session, ev.shiftKey ? snapTime(t, times, now.pps, 10) : t);
    };
    to(e);
    drag(e, { move: to, end: () => {} }, 0);
  };

  const dragWork = (e: ReactPointerEvent, edge: 0 | 1) => {
    e.preventDefault();
    e.stopPropagation();
    const times = snapPoints();
    drag(e, {
      move(ev) {
        const view = session.view.getState();
        const now = latest.current.axis;
        const comp = session.comp();
        const t = snapToFrame(
          snapTime(toTime(trackX(ev.clientX), now.left, now.pps), times, now.pps),
          comp.fps,
        );
        const [a, b] = view.work ?? [0, comp.duration];
        const frame = 1 / comp.fps;
        view.set({
          work:
            edge === 0
              ? [Math.max(0, Math.min(t, b - frame)), b]
              : [a, Math.min(comp.duration, Math.max(t, a + frame))],
        });
      },
      end: () => {},
    });
  };

  // ── keys ────────────────────────────────────────────────────────────────────
  // biome-ignore lint/correctness/useExhaustiveDependencies: reads the latest state through refs
  const handlers = useMemo<KeyHandlers>(
    () => ({
      toggle(ref, add) {
        session.view.getState().selectKeys([ref], add);
      },
      nudge(ref, frames) {
        const view = session.view.getState();
        const has = view.keys.some(
          (k) => k.layerId === ref.layerId && k.path === ref.path && Math.abs(k.t - ref.t) < 1e-4,
        );
        const chosen = has ? view.keys : [ref];
        const comp = session.comp();
        const moved = moveKeys(comp, chosen, frames / comp.fps);
        if (session.run(moved.ops, "Move keyframes", "nudge-keys")) return;
        view.selectKeys(moved.keys);
        // The moved diamond is a new element; keep the keyboard on it.
        const t = Math.round((ref.t + moved.delta) * 1e6) / 1e6;
        requestAnimationFrame(() => {
          const rows = list.current?.querySelectorAll<HTMLElement>(
            `[data-row="${ref.layerId} ${ref.path}"] .tl-key`,
          );
          for (const el of rows ?? []) {
            if (Math.abs(Number(el.dataset.t) - t) < 1e-4) el.focus();
          }
        });
      },
      down(e, ref) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const view = session.view.getState();
        view.play(false);
        const picked = view.keys.some(
          (k) => k.layerId === ref.layerId && k.path === ref.path && Math.abs(k.t - ref.t) < 1e-4,
        );
        if (e.shiftKey) {
          view.set({
            keys: picked
              ? view.keys.filter(
                  (k) =>
                    !(
                      k.layerId === ref.layerId &&
                      k.path === ref.path &&
                      Math.abs(k.t - ref.t) < 1e-4
                    ),
                )
              : [...view.keys, ref],
          });
          if (picked) return;
        } else if (!picked) view.selectKeys([ref]);
        const from = session.view.getState().keys;
        const times = snapPoints([], from);
        const comp = session.comp();
        const edit = session.begin("Move keyframes");
        let moved = from;
        drag(e, {
          move(ev, dx) {
            const now = latest.current.axis;
            let t = ref.t + dx / now.pps;
            if (latest.current.snap && !isFree(ev)) t = snapTime(t, times, now.pps);
            // No key may move before the start.
            const earliest = Math.min(...from.map((k) => k.t));
            const result = moveKeys(comp, from, Math.max(t - ref.t, -earliest));
            moved = result.keys;
            edit.update(result.ops);
            session.view.getState().set({ keys: moved });
          },
          end(didMove) {
            if (didMove) edit.commit();
            else {
              edit.cancel();
              if (!e.shiftKey) session.view.getState().selectKeys([ref]);
            }
          },
          cancel() {
            edit.cancel();
            session.view.getState().set({ keys: from });
          },
        });
      },
    }),
    [session],
  );

  // ── bars ────────────────────────────────────────────────────────────────────
  const barDown = (e: ReactPointerEvent, id: string, part: "move" | "start" | "end") => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (document.activeElement as HTMLElement | null)?.blur();
    const view = session.view.getState();
    view.play(false);
    view.set({ keys: [] });
    if (e.shiftKey || e.ctrlKey || e.metaKey) view.toggleLayer(id);
    else if (!view.layers.includes(id)) view.selectLayers([id]);
    const comp = session.comp();
    const layer = comp.layers[id];
    const ids = session.view.getState().layers;
    if (!layer || layer.locked || !ids.includes(id)) return;
    if (view.cut !== "select") return cutDown(e, id, part, view.cut);
    const times = snapPoints(ids);
    const edit = session.begin(part === "move" ? "Move layers" : "Trim layers");
    const anchor = part === "end" ? layer.end : layer.start;
    drag(e, {
      move(ev, dx) {
        const now = latest.current.axis;
        let t = anchor + dx / now.pps;
        if (latest.current.snap && !isFree(ev)) {
          if (part === "move") {
            // Either end of the grabbed bar may catch.
            const byStart = snapTime(t, times, now.pps);
            const length = layer.end - layer.start;
            const byEnd = snapTime(t + length, times, now.pps) - length;
            t = byStart !== t ? byStart : byEnd;
          } else t = snapTime(t, times, now.pps);
        }
        edit.update(
          part === "move" ? moveLayers(comp, ids, t - anchor) : trimLayers(comp, ids, part, t),
        );
      },
      end(moved) {
        if (moved) edit.commit();
        else edit.cancel();
      },
      cancel: () => edit.cancel(),
    });
  };

  /** The same drag with a cutting tool: the edge nearest to the pointer, or the whole clip. */
  const cutDown = (
    e: ReactPointerEvent,
    id: string,
    part: "move" | "start" | "end",
    tool: Exclude<typeof cutTool, "select">,
  ) => {
    const comp = session.comp();
    const { doc } = session.editor.getState();
    const layer = comp.layers[id];
    if (!layer) return;
    const { axis: now } = latest.current;
    const at = toTime(trackX(e.clientX), now.left, now.pps);
    const near = at - layer.start < layer.end - at ? "start" : "end";
    const edge = part === "move" ? near : part;
    const { layers: ids, set } = session.view.getState();
    set({ cutEdge: edge });
    const anchor = layer[edge];
    const times = snapPoints(ids);
    const edit = session.begin(stepName(tool));
    drag(e, {
      move(ev, dx) {
        const { pps: zoomed } = latest.current.axis;
        let t = anchor + dx / zoomed;
        if (tool !== "slip" && latest.current.snap && !isFree(ev)) t = snapTime(t, times, zoomed);
        const { ops, by } = cut(doc, comp, { tool, edge, id, ids }, t - anchor);
        edit.update(ops);
        set({ cutBy: Math.round(by * comp.fps) });
      },
      end(moved) {
        set({ cutBy: null });
        if (moved) edit.commit();
        else edit.cancel();
      },
      cancel() {
        set({ cutBy: null });
        edit.cancel();
      },
    });
  };

  // ── reorder by dragging a name ──────────────────────────────────────────────
  const reorder = useCallback(
    (e: ReactPointerEvent, id: string) => {
      if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.pointerType === "touch")
        return;
      const view = session.view.getState();
      const moving = view.layers.includes(id) ? view.layers : [id];
      let target: number | null = null;
      drag(
        e,
        {
          move(ev) {
            const el = list.current;
            if (!el) return;
            const y = ev.clientY - el.getBoundingClientRect().top + el.scrollTop;
            const all = rowsNow(session);
            const at = Math.round(y / rowHeight);
            // Between layers only: count the layer rows above the pointer.
            target = all.slice(0, Math.max(0, at)).filter((r) => r.kind === "layer").length;
            let seen = 0;
            const index = all.findIndex((r) => r.kind === "layer" && seen++ === target);
            setDrop((index < 0 ? all.length : index) * rowHeight);
          },
          end(moved) {
            setDrop(null);
            if (!moved || target === null) return;
            const comp = session.comp();
            session.run(
              [
                {
                  type: "layer.move",
                  params: {
                    compositionId: comp.id,
                    layerIds: [...moving],
                    index: dropIndex(comp, moving, target),
                  },
                },
              ],
              "Reorder layers",
            );
          },
          cancel: () => setDrop(null),
        },
        6,
      );
    },
    [session, rowHeight],
  );

  // ── marquee over empty track ────────────────────────────────────────────────
  const boxSelect = (e: ReactPointerEvent) => {
    const el = list.current;
    if (e.button !== 0 || !el || trackX(e.clientX) < 0) return;
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    const rect = () => el.getBoundingClientRect();
    const start = { x: trackX(e.clientX), y: e.clientY - rect().top + el.scrollTop };
    const add = e.shiftKey;
    const before = add ? session.view.getState().keys : [];
    if (!add) session.view.getState().set({ keys: [] });
    drag(e, {
      move(ev) {
        const x = trackX(ev.clientX);
        const y = ev.clientY - rect().top + el.scrollTop;
        const box = {
          x: Math.min(x, start.x),
          y: Math.min(y, start.y),
          w: Math.abs(x - start.x),
          h: Math.abs(y - start.y),
        };
        setMarquee(box);
        const now = latest.current.axis;
        const from = toTime(box.x, now.left, now.pps);
        const to = toTime(box.x + box.w, now.left, now.pps);
        const found: KeyRef[] = [];
        const all = rowsNow(session);
        const lastRow = Math.min(all.length - 1, Math.floor((box.y + box.h) / rowHeight));
        for (let i = Math.max(0, Math.floor(box.y / rowHeight)); i <= lastRow; i++) {
          const row = all[i];
          const centre = i * rowHeight + rowHeight / 2;
          if (row?.kind !== "prop" || centre < box.y - 5 || centre > box.y + box.h + 5) continue;
          for (const k of keysBetween(row.prop.anim?.keys ?? [], from, to)) {
            found.push({ layerId: row.layer.id, path: row.prop.path, t: k.t });
          }
        }
        session.view.getState().selectKeys([...before, ...found]);
      },
      end: () => setMarquee(null),
    });
  };

  const span = work ?? [0, comp.duration];
  const marks = ticks(left, pps, width, comp.fps);
  const endX = toX(comp.duration, left, pps);
  const holds = keys.length > 0 && allHeld();
  function allHeld() {
    return groupKeys(keys).every(({ ref, times }) => {
      const layer = comp.layers[ref.layerId];
      const prop: Prop | undefined = layer && propAt(layer, ref.path);
      return times.every((t) => prop?.anim?.keys?.find((k) => Math.abs(k.t - t) < 1e-4)?.hold);
    });
  }

  return (
    <section
      className="comp-timeline"
      aria-label="Timeline"
      data-cut={cutTool}
      style={{ "--tl-head": `${headWidth}px`, "--tl-row": `${rowHeight}px` } as React.CSSProperties}
    >
      <div className="tl-bar">
        <IconButton
          icon={playing ? Pause : Play}
          label={playing ? "Pause" : "Play"}
          shortcut="Space"
          onPress={() => act.togglePlay(session)}
        />
        <IconButton
          icon={Repeat}
          label="Loop"
          aria-pressed={loop}
          onPress={() => session.view.getState().set({ loop: !loop })}
        />
        <RecordButton />
        <TimeField fps={comp.fps} />
        <span className="sep" />
        <CutBar />
        <div className="spacer" />
        {keys.length > 0 ? (
          <>
            <Menu trigger={<RacButton className="btn btn-ghost">Ease</RacButton>}>
              {(Object.keys(EASINGS) as EasingName[]).map((name) => (
                <MenuItem
                  key={name}
                  id={name}
                  {...(name === "easy" && { hint: "F9" })}
                  onAction={() => act.ease(session, name)}
                >
                  {EASINGS[name].label}
                </MenuItem>
              ))}
            </Menu>
            <RacButton
              className="btn btn-ghost"
              aria-pressed={holds}
              onPress={() => act.hold(session, !holds)}
            >
              Hold
            </RacButton>
            <span className="sep" />
          </>
        ) : null}
        <IconButton icon={Magnet} label="Snap" aria-pressed={snap} onPress={() => setSnap(!snap)} />
        <IconButton
          icon={ChartSpline}
          label="Curve editor"
          shortcut="Shift+F3"
          aria-pressed={graph}
          onPress={() => session.view.getState().set({ graph: !graph })}
        />
        <span className="sep" />
        <IconButton
          icon={Minus}
          label="Zoom timeline out"
          shortcut="-"
          onPress={() => zoom(1 / 1.5)}
        />
        <IconButton icon={Plus} label="Zoom timeline in" shortcut="=" onPress={() => zoom(1.5)} />
        <IconButton
          icon={Maximize}
          label="Fit timeline"
          shortcut="0"
          onPress={() => session.view.getState().set({ pps: 0, left: 0 })}
        />
      </div>
      <div ref={body} className="tl-body">
        <div className="tl-ruler-row">
          <div className="tl-head tl-head-top">
            <span className="tl-col-name">Layer</span>
            {columns ? (
              <div className="tl-links tl-col-links" aria-hidden>
                <span>Mode</span>
                <span>Matte</span>
                <span>Parent</span>
              </div>
            ) : null}
          </div>
          <div className="tl-ruler" data-testid="ruler" onPointerDown={scrub}>
            {marks.map((m) => (
              <span
                key={m.t}
                className="tl-tick"
                data-major={m.major || undefined}
                style={{ left: toX(m.t, left, pps) }}
              >
                {toX(m.t, left, pps) < width - 52 ? m.label : null}
              </span>
            ))}
            <div
              className="tl-work"
              style={{ left: toX(span[0], left, pps), width: (span[1] - span[0]) * pps }}
            >
              <span data-testid="work-start" onPointerDown={(e) => dragWork(e, 0)} />
              <span data-testid="work-end" onPointerDown={(e) => dragWork(e, 1)} />
            </div>
            <EntryMarks axis={axis} />
            <Playhead axis={axis} className="tl-head-marker" />
          </div>
        </div>
        <div className="tl-main">
          <div
            ref={list}
            className="tl-scroll"
            onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
            onPointerDown={(e) => {
              if ((e.target as Element).closest(".tl-track") && !graph) boxSelect(e);
            }}
          >
            <div className="tl-rows" style={{ height: rows.length * rowHeight }}>
              {rows.slice(first, last).map((row, i) => (
                <div
                  key={row.id}
                  className="tl-row"
                  data-kind={row.kind}
                  data-row={row.id}
                  style={{ top: (first + i) * rowHeight }}
                >
                  {row.kind === "layer" ? (
                    <LayerHead
                      layer={row.layer}
                      number={row.number}
                      open={Boolean(open[row.layer.id])}
                      selected={layers.includes(row.layer.id)}
                      columns={columns}
                      onReorder={reorder}
                    />
                  ) : (
                    <PropHead row={row} />
                  )}
                  <div className="tl-track">
                    {graph ? null : row.kind === "layer" ? (
                      <>
                        <LayerBar
                          layer={row.layer}
                          axis={axis}
                          selected={layers.includes(row.layer.id)}
                          edge={
                            (cutTool === "ripple" || cutTool === "roll") &&
                            layers.at(-1) === row.layer.id
                              ? cutEdge
                              : undefined
                          }
                          onDown={barDown}
                        />
                        {transitions
                          .filter((t) => t.owner.id === row.layer.id)
                          .map((t) => (
                            <TransitionMark key={t.to ? "in" : "out"} span={t} axis={axis} />
                          ))}
                      </>
                    ) : (
                      <KeyTrack
                        layerId={row.layer.id}
                        prop={row.prop}
                        axis={axis}
                        fps={comp.fps}
                        name={`${row.layer.name} ${propName(row.prop)}`}
                        picked={keys
                          .filter((k) => k.layerId === row.layer.id && k.path === row.prop.path)
                          .map((k) => k.t)
                          .join(",")}
                        handlers={handlers}
                      />
                    )}
                  </div>
                </div>
              ))}
              {drop !== null ? <div className="tl-drop" style={{ top: drop }} /> : null}
              {marquee ? (
                <div
                  className="tl-marquee"
                  style={{
                    left: headWidth + marquee.x,
                    top: marquee.y,
                    width: marquee.w,
                    height: marquee.h,
                  }}
                />
              ) : null}
            </div>
          </div>
          {graph ? <CurveEditor axis={axis} /> : null}
          <div className="tl-overlay" aria-hidden>
            <div className="tl-after" style={{ left: Math.max(0, endX) }} />
            <Playhead axis={axis} className="tl-playhead" />
          </div>
        </div>
      </div>
    </section>
  );
}
