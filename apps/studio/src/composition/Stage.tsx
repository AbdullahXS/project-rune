import type { Vec2 } from "@rune/document";
import { objectMatrix } from "@rune/motion";
import { Activity, Grid2x2, Maximize, Minus, Plus } from "lucide-react";
import {
  lazy,
  type PointerEvent as ReactPointerEvent,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem } from "../ui/primitives.tsx";
import { SafeAreas } from "../workspaces/SafeAreas.tsx";
import { useComposition, useSession, useStillTime, useView } from "./context.tsx";
import { useProxies } from "./film/proxies.ts";
import { drag } from "./gesture.ts";
import { linkStage } from "./mesh/stage-link.ts";
import { type Guide, moveDrag, type Screen, StageOverlay, toScreen } from "./StageOverlay.tsx";
import { sceneOf, toSceneTime, withScenes } from "./scene/bind.ts";
import { dollyOrbit, panOrbit, startOrbit, turnOrbit, viewedDoc } from "./scene/orbit.ts";
import { dragObjects, pickObject, type SceneStage } from "./scene/SceneOverlay.tsx";
import { SceneTools } from "./scene/SceneTools.tsx";
import { originOf, sightOf, sizeAt } from "./scene/view.ts";
import { stageModel } from "./stage-model.ts";
import { useRenderer } from "./use-renderer.ts";
import type { Quality } from "./view-store.ts";

const ScopesPanel = lazy(() => import("./film/ScopesPanel.tsx"));
const QUALITY: Record<Quality, string> = {
  auto: "Auto",
  full: "Full",
  half: "Half",
  quarter: "Quarter",
};
const MeshLayer = lazy(async () => ({ default: (await import("./mesh/index.ts")).MeshLayer }));
const MeshTools = lazy(async () => ({ default: (await import("./mesh/index.ts")).MeshTools }));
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
  const proxies = useProxies((s) => s.shown);
  const anyProxy = useProxies((s) => [...s.of.values()].some((p) => p.is === "ready"));
  const quality = useView((s) => s.quality);
  const selected = useView((s) => s.layers);
  const pathEdit = useView((s) => s.pathEdit);
  const point = useView((s) => s.point);
  const missing = useView((s) => s.missing);
  const notice = useView((s) => s.notice);
  // Keys are drawn differently when picked.
  useView((s) => s.keys);
  const orbit = useView((s) => s.orbit);
  useView((s) => s.objects);
  useView((s) => s.tool);
  const meshEdit = useView((s) => s.meshEdit);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 800, height: 450 });
  const [guides, setGuides] = useState<Guide[]>([]);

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
  const screen: Screen = {
    zoom: scale,
    origin: [
      Math.round(size.width / 2 - (comp.width * scale) / 2 + pan[0]),
      Math.round(size.height / 2 - (comp.height * scale) / 2 + pan[1]),
    ],
  };
  const latest = useRef({ screen, size });
  latest.current = { screen, size };
  const { engine, families, problem, renderer } = useRenderer(
    canvas,
    () => latest.current.screen.zoom * (window.devicePixelRatio || 1),
  );

  const model = useMemo(() => {
    if (!engine) return null;
    const seen = viewedDoc(doc, { orbit, layers: selected, compositionId: comp.id });
    const shown = seen === doc ? comp : withScenes(seen, seen.compositions?.[comp.id] ?? comp);
    return stageModel(engine, seen, shown, time, families);
  }, [engine, doc, comp, time, families, orbit, selected]);
  if (renderer && model) {
    linkStage(session, {
      renderer,
      scene: (id) => sightOf(model.frame(id))?.frame ?? null,
    });
  }
  const primary = comp.layers[selected.at(-1) ?? ""];
  const sceneStage = (): SceneStage | null => {
    const layer = session.comp().layers[session.view.getState().layers.at(-1) ?? ""];
    return model && layer?.type === "scene" ? { session, model, layer, pointer } : null;
  };

  /** The free view, begun from the scene's camera when there is none yet. */
  const freeView = () => {
    const now = session.view.getState();
    const stage = sceneStage();
    if (now.orbit || !stage) return now.orbit;
    const scene = sceneOf(stage.layer);
    const object = scene?.objects[now.objects.at(-1) ?? ""];
    const focus =
      scene && object && object.type !== "camera"
        ? originOf(objectMatrix(scene, object, toSceneTime(stage.layer, now.time)))
        : undefined;
    return startOrbit(comp, session.editor.getState().doc, stage.layer, now.time, focus);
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
  const freeRef = useRef(freeView);
  freeRef.current = freeView;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        zoomRef.current(latest.current.screen.zoom * Math.exp(-e.deltaY * 0.002), [
          e.clientX - r.left,
          e.clientY - r.top,
        ]);
        return;
      }
      const state = session.view.getState();
      const from = e.altKey && freeRef.current();
      if (from) return state.set({ orbit: dollyOrbit(from, Math.exp(e.deltaY * 0.001)) });
      const [x, y] = state.pan;
      state.set({
        zoom: latest.current.screen.zoom,
        pan: e.shiftKey ? [x - e.deltaY, y] : [x - e.deltaX, y - e.deltaY],
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [session]);

  const onPointerDown = (e: ReactPointerEvent) => {
    const view = session.view.getState();
    // Alt and the left button walks around the scene, the middle one moves along with it.
    const orbiting = e.altKey && e.button < 2 && !view.pathEdit ? freeView() : null;
    if (orbiting) {
      e.preventDefault();
      const stage = sceneStage();
      const sight = stage && sightOf(stage.model.frame(stage.layer.id));
      const size = sight ? sizeAt(sight, orbiting.target) * latest.current.screen.zoom : 0;
      drag(
        e,
        {
          move: (_, dx, dy) =>
            view.set({
              orbit: e.button
                ? panOrbit(orbiting, dx, dy, size > 0 ? 1 / size : 1)
                : turnOrbit(orbiting, dx, dy),
            }),
          end: () => {},
          cancel: () => view.set({ orbit: view.orbit }),
        },
        1,
      );
      return;
    }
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
    const hit = model.hit(pointer(e));
    if (view.pathEdit) {
      view.set({ point: null });
      if (hit !== view.pathEdit.layerId) view.set({ pathEdit: null });
      return;
    }
    if (!hit) {
      if (!e.shiftKey) view.selectLayers([]);
      return;
    }
    // Inside the picked scene a press picks its objects; elsewhere on it, it moves the layer.
    const stage = hit === view.layers.at(-1) ? sceneStage() : null;
    if (stage && renderer && pickObject(stage, renderer, e)) {
      e.preventDefault();
      if (!e.shiftKey) dragObjects(stage, e);
      return;
    }
    if (stage && (e.shiftKey || view.orbit)) return;
    view.set({ keys: [] });
    if (e.shiftKey) view.toggleLayer(hit);
    else if (!view.layers.includes(hit)) view.selectLayers([hit]);
    else view.selectLayers([...view.layers.filter((id) => id !== hit), hit]);
    if (!session.view.getState().layers.includes(hit)) return;
    e.preventDefault();
    moveDrag(e, session, model, doc, latest.current.screen.zoom, pointer, setGuides);
  };

  const paper = {
    left: screen.origin[0],
    top: screen.origin[1],
    width: comp.width * scale,
    height: comp.height * scale,
  };

  return (
    <div className="comp-stage-area">
      {/* Pointer editing; arrow keys nudge and every value is in the inspector. */}
      <div ref={wrap} className="comp-stage" data-testid="stage" onPointerDown={onPointerDown}>
        <div className="comp-paper" data-grid={grid || undefined} style={paper}>
          <canvas ref={canvas} role="img" aria-label={`${comp.name} preview`} />
          <SafeAreas width={comp.width} height={comp.height} />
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
      ) : primary?.type === "scene" ? (
        <SceneTools layer={primary} start={freeView} />
      ) : null}
      <div className="comp-zoom" role="toolbar" aria-label="View">
        <IconButton icon={Minus} label="Zoom out" onPress={() => zoomTo(scale / 1.25)} />
        <Menu
          trigger={
            <RacButton className="btn btn-ghost comp-zoom-value" aria-label="Zoom">
              {Math.round(scale * 100)}%
            </RacButton>
          }
        >
          {[0.25, 0.5, 1, 2, 4].map((z) => (
            <MenuItem key={z} id={String(z)} onAction={() => zoomTo(z)}>
              {`${z * 100}%`}
            </MenuItem>
          ))}
        </Menu>
        <IconButton icon={Plus} label="Zoom in" onPress={() => zoomTo(scale * 1.25)} />
        <IconButton
          icon={Maximize}
          label="Fit"
          onPress={() => session.view.getState().set({ zoom: 0, pan: [0, 0] })}
        />
        <IconButton
          icon={Grid2x2}
          label="Transparency grid"
          aria-pressed={grid}
          onPress={() => session.view.getState().set({ grid: !grid })}
        />
        <IconButton
          icon={Activity}
          label="Scopes"
          aria-pressed={scopes}
          onPress={() => session.view.getState().set({ scopes: !scopes })}
        />
        <Menu
          trigger={
            <RacButton className="btn btn-ghost" aria-label="Preview quality">
              {QUALITY[quality]}
            </RacButton>
          }
        >
          {(Object.keys(QUALITY) as Quality[]).map((q) => (
            <MenuItem key={q} id={q} onAction={() => session.view.getState().set({ quality: q })}>
              {QUALITY[q]}
            </MenuItem>
          ))}
          {anyProxy ? (
            <MenuItem id="proxies" onAction={() => useProxies.setState({ shown: !proxies })}>
              {proxies ? "Show original footage" : "Show proxies"}
            </MenuItem>
          ) : null}
        </Menu>
      </div>
    </div>
  );
}
