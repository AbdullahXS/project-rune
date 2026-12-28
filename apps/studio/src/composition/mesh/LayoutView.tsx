import type { Vec2 } from "@rune/document";
import { convert, layoutPieces, type Mesh } from "@rune/mesh";
import {
  type PointerEvent as ReactPointerEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useStore } from "zustand";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { useSession } from "../context.tsx";
import { round } from "../geometry.ts";
import { drag } from "../gesture.ts";
import { sceneOf } from "../scene/bind.ts";
import { beginStep, current, meshState, pick, targetOf } from "./state.ts";
import { STEP_NAMES, type StepOf } from "./steps.ts";

/** The pieces of the texture layout in their square: seen, picked, moved, turned and scaled. */

const EDGE = 12;

/** The face at a place of the layout; the last one drawn wins. */
function faceAtPlace(mesh: Mesh, [u, v]: Vec2): number {
  const uv = mesh.uv as Float32Array;
  for (let f = mesh.faceCount - 1; f >= 0; f--) {
    let inside = false;
    for (let h = mesh.starts[f]!, p = mesh.starts[f + 1]! - 1; h < mesh.starts[f + 1]!; p = h++) {
      const [ax, ay, bx, by] = [uv[h * 2]!, uv[h * 2 + 1]!, uv[p * 2]!, uv[p * 2 + 1]!];
      if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;
    }
    if (inside) return f;
  }
  return -1;
}

export function LayoutView() {
  const session = useSession();
  const store = meshState(session);
  const shown = useStore(store, (s) => s.shown);
  useStore(store, (s) => s.picked);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [side, setSide] = useState(0);
  const doc = session.editor.getState().doc;
  const urls = useAssetUrls(doc.assets);

  const now = current(session);
  const mesh = now?.mesh;
  const pieces = useMemo(() => (mesh?.uv ? layoutPieces(mesh) : null), [mesh]);
  const target = targetOf(session);
  const scene = sceneOf(target?.layer);
  // The picture of the first material that has one lies behind the pieces.
  const source = target?.object.materials
    .map((id) => scene?.materials[id]?.maps?.color?.source)
    .find((s) => s?.kind === "asset");
  const picture = source?.kind === "asset" ? urls.get(source.assetId) : undefined;

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setSide(Math.min(el.clientWidth, el.clientHeight)));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const size = Math.max(1, side - EDGE * 2);
  const place = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = canvas.current?.getBoundingClientRect();
    return [
      (e.clientX - (r?.left ?? 0) - EDGE) / size,
      1 - (e.clientY - (r?.top ?? 0) - EDGE) / size,
    ];
  };

  useLayoutEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || !side) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = side * dpr;
    el.height = side * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(el);
    const colour = (name: string) => css.getPropertyValue(name).trim();
    ctx.strokeStyle = colour("--border-strong");
    ctx.strokeRect(EDGE - 0.5, EDGE - 0.5, size + 1, size + 1);
    if (!mesh?.uv || !pieces || !now) return;
    const { uv } = mesh;
    const x = (h: number) => EDGE + uv[h * 2]! * size;
    const y = (h: number) => EDGE + (1 - uv[h * 2 + 1]!) * size;
    const path = (f: number) => {
      const from = mesh.starts[f]!;
      ctx.moveTo(x(from), y(from));
      for (let h = from + 1; h < mesh.starts[f + 1]!; h++) ctx.lineTo(x(h), y(h));
      ctx.closePath();
    };
    const chosen = new Set(now.picked.ids.length ? convert(mesh, now.picked, "face").ids : []);
    ctx.beginPath();
    for (let f = 0; f < mesh.faceCount; f++) path(f);
    ctx.globalAlpha = picture ? 0.12 : 0.3;
    ctx.fillStyle = colour("--text-muted");
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    for (const f of chosen) path(f);
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = colour("--accent");
    ctx.fill();
    ctx.globalAlpha = Math.min(0.8, 4000 / mesh.faceCount);
    ctx.beginPath();
    for (let f = 0; f < mesh.faceCount; f++) path(f);
    ctx.strokeStyle = colour("--text-muted");
    ctx.lineWidth = 0.75;
    ctx.stroke();
    // Outlines of the pieces, those with something picked stand out.
    const own = new Set([...chosen].map((f) => pieces.home[f]!));
    for (const picked of [false, true]) {
      ctx.beginPath();
      for (let h = 0; h < mesh.cornerCount; h++) {
        const id = pieces.home[mesh.faceOf[h]!]!;
        const t = mesh.twin[h]!;
        if (own.has(id) !== picked || (t >= 0 && pieces.home[mesh.faceOf[t]!] === id)) continue;
        ctx.moveTo(x(h), y(h));
        ctx.lineTo(x(mesh.next(h)), y(mesh.next(h)));
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colour(picked ? "--accent" : "--text");
      ctx.lineWidth = picked ? 2 : 1.25;
      ctx.stroke();
    }
  });

  if (!mesh?.uv || !pieces || !now) return null;

  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const from = place(e);
    const f = faceAtPlace(mesh, from);
    const faces = now.picked.ids.length ? convert(mesh, now.picked, "face").ids : [];
    const touched = new Set(faces.map((i) => pieces.home[i]!));
    if (f < 0) {
      if (!e.shiftKey) pick(session, { mode: "face", ids: [] });
      return;
    }
    const piece = pieces.home[f]!;
    const all = pieces.faces[piece]!;
    if (e.shiftKey) {
      const rest = faces.filter((i) => pieces.home[i] !== piece);
      pick(session, { mode: "face", ids: touched.has(piece) ? rest : [...rest, ...all] });
      return;
    }
    if (!touched.has(piece)) pick(session, { mode: "face", ids: all });
    const gesture = beginStep(session, STEP_NAMES.layout);
    if (!gesture) return;
    const { tool } = store.getState();
    const step = { kind: "layout", by: [0, 0], turn: 0, scale: 1 } as StepOf<"layout">;
    drag(e, {
      move(ev, dx) {
        const to = place(ev);
        if (tool === "turn") {
          const turn = -dx / 2;
          gesture.show({
            ...step,
            turn: ev.shiftKey ? Math.round(turn / 15) * 15 : round(turn, 1),
          });
        } else if (tool === "scale") {
          gesture.show({ ...step, scale: round(Math.exp(dx / 150), 3) });
        } else {
          let by: Vec2 = [round(to[0] - from[0], 4), round(to[1] - from[1], 4)];
          if (ev.shiftKey) by = Math.abs(by[0]) > Math.abs(by[1]) ? [by[0], 0] : [0, by[1]];
          gesture.show({ ...step, by });
        }
      },
      end: (moved) => (moved ? gesture.end() : gesture.cancel()),
      cancel: () => gesture.cancel(),
    });
  };

  return (
    <div className="mesh-layout" data-busy={shown ? true : undefined}>
      {picture ? (
        <img
          src={picture}
          alt=""
          draggable={false}
          style={{ left: EDGE, top: EDGE, width: size, height: size }}
        />
      ) : null}
      <canvas
        ref={canvas}
        role="img"
        aria-label="Texture layout"
        data-testid="mesh-layout"
        onPointerDown={down}
      />
    </div>
  );
}
