import type { Vec2, Vec3 } from "@rune/document";
import {
  lazy,
  type PointerEvent as ReactPointerEvent,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { At, Pinch } from "../touch/surface.ts";
import { TouchBar } from "../touch/TouchBar.tsx";
import { useTouchSurface } from "../touch/use-surface.ts";
import { SafeAreas } from "../workspaces/SafeAreas.tsx";
import { duplicate, remove } from "./actions.ts";
import { useComposition, useSession, useStillTime, useView } from "./context.tsx";
import { drag } from "./gesture.ts";
import { linkStage } from "./mesh/stage-link.ts";
import { StageBar } from "./StageBar.tsx";
import { type Guide, moveDrag, type Screen, StageOverlay, toScreen } from "./StageOverlay.tsx";
import { activeScene } from "./scene/active.ts";
import { withScenes } from "./scene/bind.ts";
import { HoverMark } from "./scene/HoverMark.tsx";
import { freeView, hold, sceneBall } from "./scene/look.ts";
import { dragObjects, type SceneStage, select } from "./scene/moves.ts";
import {
  besideTarget,
  dollyOrbit,
  orbitIn,
  panOrbit,
  turnOrbit,
  unitsOf,
  viewedDoc,
} from "./scene/orbit.ts";
import { framedObjects } from "./scene/pick.ts";
import { SceneTools, SceneView } from "./scene/SceneTools.tsx";
import { onPlane, rayAt, sightOf, toComp } from "./scene/view.ts";
import { stageModel } from "./stage-model.ts";
import { useRenderer } from "./use-renderer.ts";

const ScopesPanel = lazy(() => import("./film/ScopesPanel.tsx"));
const MeshLayer = lazy(async () => ({ default: (await import("./mesh/index.ts")).MeshLayer }));
const MeshTools = lazy(async () => ({ default: (await import("./mesh/index.ts")).MeshTools }));
/** What a finger takes hold of though it is drawn smaller. Arms of the 3D handles are wide enough. */
const GRIPS =
  ".ov-handle, .ov-knob, .ov-key, .ov-grab:not(.ov-anchor *), .ov-track-size, .ov-plane, .gh-end, .gh-stop, .gh-centre";
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 16;

export function Stage() {
  const session = useSession();
  const { doc, comp } = useComposition();
  const time = useStillTime();
  const playing = useView((s) => s.playing);
  const zoom = useView((s) => s.zoom);
  const pan = useView((s) => s.pan);
  const grid = useView((s) => s.grid);
  const scopes = useView((s) => s.scopes);
  const selected = useView((s) => s.layers);
  const pathEdit = useView((s) => s.pathEdit);
  const point = useView((s) => s.point);
  const missing = useView((s) => s.missing);
  const notice = useView((s) => s.notice);
  // Keys are drawn differently when picked.
  useView((s) => s.keys);
  const orbit = useView((s) => orbitIn(session.comp(), s));
  const stage = useView((s) => s.stage);
  const live = useView((s) => s.live);
  useView((s) => s.objects);
  useView((s) => s.tool);
  useView((s) => s.ownAxes);
  const meshEdit = useView((s) => s.meshEdit);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 800, height: 450 });
  const [guides, setGuides] = useState<Guide[]>([]);
  const [frame, setFrame] = useState<[Vec2, Vec2] | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([entry]) => {
      const r = entry?.contentRect;
      if (r) setSize({ width: r.width, height: r.height });
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Room below for the view controls, so they do not lie over the picture.
  const pad = size.width < 500 ? 16 : 40;
  const fit = Math.max(
    MIN_ZOOM,
    Math.min((size.width - pad) / comp.width, (size.height - 88) / comp.height),
  );
  const scale = zoom || fit;
  const seen = useMemo(
    () => viewedDoc(doc, { orbit, layers: selected, compositionId: comp.id, stage, time }),
    [doc, orbit, selected, comp.id, stage, time],
  );
  // The free view fills the stage, pixel for pixel; the picture keeps its place otherwise.
  const free = seen !== doc;
  const screen: Screen = free
    ? { zoom: 1, origin: [0, 0] }
    : {
        zoom: scale,
        origin: [
          Math.round(size.width / 2 - (comp.width * scale) / 2 + pan[0]),
          Math.round(size.height / 2 - (comp.height * scale) / 2 + pan[1]),
        ],
      };
  // What is drawn has the size the stage has now, also in the first moment.
  useLayoutEffect(() => {
    const { width, height } = size;
    const now = session.view.getState().stage;
    if (now.width === width && now.height === height && now.fit === scale) return;
    session.view.getState().set({ stage: { width, height, fit: scale } });
  }, [session, size, scale]);
  const latest = useRef({ screen, size });
  latest.current = { screen, size };
  const { engine, families, problem, renderer } = useRenderer(
    canvas,
    () => latest.current.screen.zoom * (window.devicePixelRatio || 1),
  );

  const model = useMemo(() => {
    if (!engine) return null;
    const shown = seen === doc ? comp : withScenes(seen, seen.compositions?.[comp.id] ?? comp);
    return stageModel(engine, seen, shown, time, families);
  }, [engine, doc, seen, comp, time, families]);
  if (renderer && model) {
    linkStage(session, {
      renderer,
      scene: (id) => sightOf(model.frame(id))?.frame ?? null,
    });
  }
  const scene = activeScene(comp, { layers: selected, time });
  const sceneStage = (): SceneStage | null => {
    const layer = activeScene(session.comp(), session.view.getState());
    const screenOf = (p: Vec2) => toScreen(latest.current.screen, p);
    return model && layer ? { session, model, layer, pointer, screen: screenOf } : null;
  };

  const pointer = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = wrap.current?.getBoundingClientRect();
    const { screen: s } = latest.current;
    return [
      (e.clientX - (r?.left ?? 0) - s.origin[0]) / s.zoom,
      (e.clientY - (r?.top ?? 0) - s.origin[1]) / s.zoom,
    ];
  };

  const zoomTo = (next: number, about?: Vec2) => {
    const { screen: s, size: box } = latest.current;
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    const at = about ?? [box.width / 2, box.height / 2];
    // The composition point under `at` stays there.
    const p: Vec2 = [(at[0] - s.origin[0]) / s.zoom, (at[1] - s.origin[1]) / s.zoom];
    session.view.getState().set({
      zoom: z,
      pan: [
        at[0] - p[0] * z - box.width / 2 + (comp.width * z) / 2,
        at[1] - p[1] * z - box.height / 2 + (comp.height * z) / 2,
      ],
    });
  };
  const zoomRef = useRef(zoomTo);
  zoomRef.current = zoomTo;
  const steadyZoom = useCallback((next: number) => zoomRef.current(next), []);
  /** The place in the scene under a point of the composition: a body, the floor, or neither. */
  const placeUnder = (p: Vec2) => {
    const at = sceneStage();
    const sight = at && sightOf(at.model.frame(at.layer.id));
    const ray = sight && rayAt(sight, p);
    if (!sight || !ray || !renderer) return null;
    const hit = renderer.meet(sight.frame, ray);
    if (hit) return hit.point;
    const floor = onPlane(ray, [0, sight.frame.ground?.y ?? 0, 0], [0, 1, 0]);
    const reach = (sceneBall(session, null)?.radius ?? 500) * 12;
    return floor && Math.hypot(...floor.map((v, i) => v - ray.from[i]!)) < reach ? floor : null;
  };
  const placeRef = useRef(placeUnder);
  placeRef.current = placeUnder;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    // While the wheel keeps turning it aims at one place, whatever comes under the pointer.
    let aim: { towards: Vec3; until: number } | null = null;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const state = session.view.getState();
      const r = el.getBoundingClientRect();
      const at: Vec2 = [e.clientX - r.left, e.clientY - r.top];
      // A pinch on a touchpad arrives as Ctrl and the wheel.
      const from = state.pathEdit ? null : freeView(session);
      if (from) {
        hold();
        const lines = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1;
        const by = Math.max(-240, Math.min(240, e.deltaY * lines * (e.ctrlKey ? 4 : 1)));
        if (!aim || e.timeStamp > aim.until) {
          const s = latest.current.screen;
          const p: Vec2 = [(at[0] - s.origin[0]) / s.zoom, (at[1] - s.origin[1]) / s.zoom];
          const { width } = session.comp();
          const towards = placeRef.current(p) ?? besideTarget(from, at, state.stage, width);
          aim = { towards, until: 0 };
        }
        aim.until = e.timeStamp + 250;
        state.set({ orbit: dollyOrbit(from, Math.exp(by * 0.0015), aim.towards) });
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        zoomRef.current(latest.current.screen.zoom * Math.exp(-e.deltaY * 0.002), at);
        return;
      }
      const [x, y] = state.pan;
      state.set({
        zoom: latest.current.screen.zoom,
        pan: e.shiftKey ? [x - e.deltaY, y] : [x - e.deltaX, y - e.deltaY],
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [session]);

  // ── two fingers ───────────────────────────────────────────────────────────────
  const pinched = useRef<((to: Pinch) => void) | null>(null);
  const beginPinch = (from: At) => {
    const view = session.view.getState();
    const r = wrap.current?.getBoundingClientRect();
    if (!r) return;
    const at: Vec2 = [from.x - r.left, from.y - r.top];
    const s = latest.current.screen;
    const p: Vec2 = [(at[0] - s.origin[0]) / s.zoom, (at[1] - s.origin[1]) / s.zoom];
    const orbit = view.pathEdit ? null : freeView(session);
    if (orbit) {
      hold();
      view.set({ hover: null });
      const { width } = session.comp();
      const towards = placeUnder(p) ?? besideTarget(orbit, at, view.stage, width);
      pinched.current = ({ k, at: to }) => {
        const near = dollyOrbit(orbit, 1 / k, towards);
        const units = unitsOf(near, view.stage, width);
        view.set({ orbit: panOrbit(near, to.x - from.x, to.y - from.y, units) });
      };
      return;
    }
    pinched.current = ({ k, at: to }) => {
      const { size: box } = latest.current;
      const { width, height } = session.comp();
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, s.zoom * k));
      view.set({
        zoom: z,
        pan: [
          to.x - r.left - p[0] * z - box.width / 2 + (width * z) / 2,
          to.y - r.top - p[1] * z - box.height / 2 + (height * z) / 2,
        ],
      });
    };
  };
  useTouchSurface(wrap, {
    view: {
      start: beginPinch,
      move: (to) => pinched.current?.(to),
      end: () => {
        pinched.current = null;
      },
    },
    undo: () => session.editor.getState().undo(),
    redo: () => session.editor.getState().redo(),
    grips: GRIPS,
    points: ".ov-key, .ov-knob, .ov-point .ov-grab",
    through: ".ov-anchor",
  });

  /** What a press picks: an object of a scene, or a layer. Empty parts of a scene let through. */
  const under = (p: Vec2): { layer: string; object?: string } | null => {
    if (!model) return null;
    let object: string | undefined;
    const layer = model.hit(p, (id) => {
      const now = session.comp().layers[id];
      const sight = now?.type === "scene" ? sightOf(model.frame(id)) : null;
      if (!sight) return false;
      const ray = rayAt(sight, p);
      object = (ray && renderer?.pick(sight.frame, ray)) || undefined;
      return !object;
    });
    return layer ? { layer, ...(object && { object }) } : null;
  };

  /** Turns, moves or approaches the view of a scene. */
  const navigate = (e: ReactPointerEvent, onPress?: () => void): boolean => {
    const view = session.view.getState();
    const from = view.pathEdit ? null : freeView(session);
    if (!from) return false;
    e.preventDefault();
    hold();
    view.set({ hover: null });
    const { width } = session.comp();
    const way = e.shiftKey ? "move" : e.ctrlKey || e.metaKey || e.button === 2 ? "near" : "turn";
    const units = unitsOf(from, view.stage, width);
    // Around what is worked on, so that it stays in sight.
    const ball = view.objects.length ? sceneBall(session, view.objects) : null;
    const sight = scene && model ? sightOf(model.frame(scene.id)) : null;
    const shown = ball && sight && toComp(sight, ball.center);
    const inside =
      shown &&
      shown[0] > 0 &&
      shown[1] > 0 &&
      model &&
      shown[0] < model.comp.width &&
      shown[1] < model.comp.height;
    const pivot = inside && ball ? ball.center : from.target;
    drag(
      e,
      {
        move: (_, dx, dy) =>
          view.set({
            orbit:
              way === "move"
                ? panOrbit(from, dx, dy, units)
                : way === "near"
                  ? dollyOrbit(from, Math.exp((dy - dx) * 0.005))
                  : turnOrbit(from, dx, dy, pivot),
          }),
        end: (moved) => moved || onPress?.(),
        cancel: () => view.set({ orbit: view.orbit }),
      },
      1,
    );
    return true;
  };

  const onPointerDown = (e: ReactPointerEvent) => {
    const view = session.view.getState();
    // The middle button, or Alt and any button, is about the view and never about what is in it.
    if ((e.button === 1 || e.altKey) && scene && navigate(e)) return;
    if (e.button === 1) {
      e.preventDefault();
      const start = view.pan;
      const z = latest.current.screen.zoom;
      drag(e, {
        move: (_, dx, dy) => view.set({ zoom: z, pan: [start[0] + dx, start[1] + dy] }),
        end: () => {},
      });
      return;
    }
    if (e.button !== 0 || !model) return;
    (document.activeElement as HTMLElement | null)?.blur();
    if (view.pathEdit) {
      view.set({ point: null });
      if (model.hit(pointer(e)) !== view.pathEdit.layerId) view.set({ pathEdit: null });
      return;
    }
    const hit = under(pointer(e));
    const now = sceneStage();
    if (hit?.object) {
      e.preventDefault();
      if (view.layers.at(-1) !== hit.layer) view.selectLayers([hit.layer]);
      select(session, hit.object, e.shiftKey);
      const next = sceneStage();
      if (next && !e.shiftKey && view.tool !== "select") dragObjects(next, e);
      return;
    }
    if (now && (!hit || hit.layer === now.layer.id)) {
      // Without a middle button a finger turns the view where nothing is.
      if (e.pointerType === "touch" && turnByFinger(e, now)) return;
      return frameObjects(e, now);
    }
    if (!hit) {
      if (!e.shiftKey) view.selectLayers([]);
      return;
    }
    view.set({ keys: [] });
    if (e.shiftKey) view.toggleLayer(hit.layer);
    else if (!view.layers.includes(hit.layer)) view.selectLayers([hit.layer]);
    else view.selectLayers([...view.layers.filter((id) => id !== hit.layer), hit.layer]);
    if (!session.view.getState().layers.includes(hit.layer)) return;
    e.preventDefault();
    moveDrag(e, session, model, doc, latest.current.screen.zoom, pointer, setGuides);
  };

  const turnByFinger = (e: ReactPointerEvent, at: SceneStage): boolean => {
    const view = session.view.getState();
    if (view.layers.at(-1) !== at.layer.id) view.selectLayers([at.layer.id]);
    return navigate(e, () => {
      if (!e.shiftKey) view.set({ objects: [], material: null, keys: [] });
    });
  };

  /** From an empty spot: a frame around the objects to pick, or nothing picked for a plain press. */
  const frameObjects = (e: ReactPointerEvent, at: SceneStage) => {
    const view = session.view.getState();
    const before = e.shiftKey ? view.objects : [];
    const place = (ev: { clientX: number; clientY: number }) => at.screen(pointer(ev));
    const from = place(e);
    e.preventDefault();
    view.set({ hover: null });
    if (view.layers.at(-1) !== at.layer.id) view.selectLayers([at.layer.id]);
    drag(e, {
      move(ev) {
        const to = place(ev);
        setFrame([from, to]);
        const inside = renderer ? framedObjects(at, renderer, from, to) : [];
        const next = [...new Set([...before, ...inside])];
        const { objects } = session.view.getState();
        if (next.join() !== objects.join()) view.set({ objects: next, material: null, keys: [] });
      },
      end(moved) {
        setFrame(null);
        if (!moved && !e.shiftKey) view.set({ objects: [], material: null, keys: [] });
      },
      cancel() {
        setFrame(null);
        view.set({ objects: view.objects });
      },
    });
  };

  const looking = useRef(0);
  const onPointerMove = (e: ReactPointerEvent) => {
    if (e.buttons || !scene || meshEdit || looking.current || !renderer) return;
    const p = { clientX: e.clientX, clientY: e.clientY };
    const over = (e.target as Element).closest(".comp-overlay") !== null;
    // Once a frame is enough, however often the mouse reports.
    looking.current = requestAnimationFrame(() => {
      looking.current = 0;
      const hit = over ? null : under(pointer(p));
      const next = hit?.object && hit.layer === scene.id ? hit.object : null;
      if (session.view.getState().hover !== next) session.view.getState().set({ hover: next });
    });
  };
  useEffect(() => () => cancelAnimationFrame(looking.current), []);

  const paper = {
    left: screen.origin[0],
    top: screen.origin[1],
    width: free ? stage.width : comp.width * scale,
    height: free ? stage.height : comp.height * scale,
  };

  return (
    <div className="comp-stage-area" data-scene={scene ? "" : undefined}>
      {/* Pointer editing; arrow keys nudge and every value is in the inspector. */}
      <div
        ref={wrap}
        className="comp-stage"
        data-testid="stage"
        data-free={free || undefined}
        data-over={useView((s) => s.hover !== null) || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerLeave={() => session.view.getState().set({ hover: null })}
      >
        <div className="comp-paper" data-grid={grid || undefined} style={paper}>
          <canvas ref={canvas} role="img" aria-label={`${comp.name} preview`} />
          {free ? null : <SafeAreas width={comp.width} height={comp.height} />}
        </div>
        <svg className="comp-overlay" aria-hidden="true">
          {model && !playing ? (
            <StageOverlay
              session={session}
              model={model}
              doc={doc}
              screen={screen}
              selected={meshEdit ? [] : selected}
              pathEdit={pathEdit}
              point={point}
              pointer={pointer}
              onGuides={setGuides}
              probe={renderer}
              scene={meshEdit ? null : scene}
              free={free}
            />
          ) : null}
          {scene && renderer && !meshEdit && !playing && model ? (
            <HoverMark stage={sceneStage() as SceneStage} probe={renderer} />
          ) : null}
          {frame ? (
            <rect
              className="ov-frame"
              x={Math.min(frame[0][0], frame[1][0])}
              y={Math.min(frame[0][1], frame[1][1])}
              width={Math.abs(frame[0][0] - frame[1][0])}
              height={Math.abs(frame[0][1] - frame[1][1])}
            />
          ) : null}
          {guides.map((g) => {
            const [x, y] = toScreen(screen, [g.at, g.at]);
            return g.axis === "x" ? (
              <line key={`x${g.at}`} x1={x} x2={x} y1={0} y2={size.height} className="ov-guide" />
            ) : (
              <line key={`y${g.at}`} y1={y} y2={y} x1={0} x2={size.width} className="ov-guide" />
            );
          })}
        </svg>
        {meshEdit && !playing ? (
          <Suspense fallback={null}>
            <MeshLayer stage={sceneStage()} screen={(p) => toScreen(screen, p)} {...size} />
          </Suspense>
        ) : null}
      </div>
      {problem ? (
        <p className="comp-notice" role="alert">
          {problem}
        </p>
      ) : notice ? (
        <p className="comp-notice" role="alert">
          {notice}
        </p>
      ) : missing.length ? (
        <p className="comp-notice" role="alert">
          Missing: {missing.join(", ")}
        </p>
      ) : null}
      {scopes ? (
        <Suspense fallback={null}>
          <ScopesPanel />
        </Suspense>
      ) : null}
      {meshEdit ? (
        <Suspense fallback={null}>
          <MeshTools />
        </Suspense>
      ) : scene ? (
        <SceneTools layer={scene} />
      ) : null}
      {scene ? <SceneView layer={scene} /> : null}
      {live ? (
        <output className="scene-live" style={{ left: live.at[0] + 18, top: live.at[1] + 18 }}>
          {live.text}
        </output>
      ) : null}
      {meshEdit ? null : (
        <TouchBar
          duplicate={selected.length ? () => duplicate(session) : undefined}
          remove={selected.length ? () => remove(session) : undefined}
        />
      )}
      <StageBar scale={free ? null : scale} zoomTo={steadyZoom} />
    </div>
  );
}
