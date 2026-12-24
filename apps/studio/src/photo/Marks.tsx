/** Marching ants, the outline being drawn, and the size of the brush under the pointer. */
import { useEffect, useRef } from "react";
import { useView } from "./session.ts";
import { isBrushTool } from "./tools.ts";

const still = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches ||
  document.documentElement.dataset.effects === "reduced";

export function Marks({ near }: { near: { x: number; y: number } | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ants = useView((v) => v.ants);
  const view = useView((v) => v.view);
  const size = useView((v) => v.size);
  const draft = useView((v) => v.draft);
  const tool = useView((v) => v.tool);
  const brush = useView((v) => (isBrushTool(v.tool) ? v.brushes[v.tool] : null));
  const source = useView((v) => v.source);
  const red = useView((v) => v.options.redSize);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = Math.max(1, Math.round(size.width * ratio));
    el.height = Math.max(1, Math.round(size.height * ratio));
    const paths: Path2D[] = [];
    if (ants?.edges.length) {
      const path = new Path2D();
      const k = ants.scale * view.zoom;
      const { edges, at } = ants;
      const x = (v: number) => Math.round((v + at.x) * k + view.x) + 0.5;
      const y = (v: number) => Math.round((v + at.y) * k + view.y) + 0.5;
      for (let i = 0; i < edges.length; i += 4) {
        path.moveTo(x(edges[i] as number), y(edges[i + 1] as number));
        path.lineTo(x(edges[i + 2] as number), y(edges[i + 3] as number));
      }
      paths.push(path);
    }
    if (draft) {
      const path = new Path2D();
      const at = (p: { x: number; y: number }): [number, number] => [
        p.x * view.zoom + view.x,
        p.y * view.zoom + view.y,
      ];
      if (draft.kind === "path") {
        for (const p of draft.points) path.lineTo(...at(p));
        if (draft.hot) path.lineTo(...at(draft.hot));
      } else if (draft.kind === "line") {
        path.moveTo(...at(draft.from));
        path.lineTo(...at(draft.to));
      } else {
        const { x, y, width, height } = draft.rect;
        const [left, top] = at({ x, y });
        const [w, h] = [width * view.zoom, height * view.zoom];
        if (draft.kind === "rectangle") path.rect(left, top, w, h);
        else path.ellipse(left + w / 2, top + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      }
      paths.push(path);
    }
    // Slanted stripes that move: one stroke for any number of pieces, unlike dashes.
    const stripes = document.createElement("canvas");
    stripes.width = stripes.height = 8;
    const s = stripes.getContext("2d") as CanvasRenderingContext2D;
    s.fillStyle = "#ffffff";
    s.fillRect(0, 0, 8, 8);
    s.fillStyle = "#000000";
    for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) s.fillRect((i + j) % 8, i, 1, 1);
    const pattern = ctx.createPattern(stripes, "repeat") as CanvasPattern;
    let step = 0;
    const draw = () => {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, size.width, size.height);
      pattern.setTransform(new DOMMatrix([1, 0, 0, 1, step % 8, 0]));
      ctx.strokeStyle = pattern;
      ctx.lineWidth = 1;
      for (const p of paths) ctx.stroke(p);
      step++;
    };
    draw();
    if (!paths.length || still()) return;
    const timer = setInterval(draw, 110);
    return () => clearInterval(timer);
  }, [ants, view, size, draft]);

  const across = brush ? brush.size : tool === "redeye" ? red : 0;
  const ring = near && across > 0 ? Math.max(3, across * view.zoom) : 0;
  const copies = tool === "clone" || tool === "heal";
  return (
    <>
      <canvas ref={canvas} className="ph-marks" aria-hidden />
      {ring && near ? (
        <svg className="ph-marks" aria-hidden>
          <g
            transform={`translate(${near.x} ${near.y}) rotate(${brush?.angle ?? 0}) scale(1 ${brush?.roundness ?? 1})`}
          >
            <circle r={ring / 2 + 0.75} className="ph-ring-dark" />
            <circle r={ring / 2} className="ph-ring" />
          </g>
          {ring < 12 ? (
            <path
              className="ph-ring"
              d={`M${near.x - 9} ${near.y}h5M${near.x + 4} ${near.y}h5M${near.x} ${near.y - 9}v5M${near.x} ${near.y + 4}v5`}
            />
          ) : null}
        </svg>
      ) : null}
      {copies && source ? (
        <svg className="ph-marks" aria-hidden>
          <g
            transform={`translate(${source.x * view.zoom + view.x} ${source.y * view.zoom + view.y})`}
          >
            <path className="ph-ring-dark" d="M-8 0H8M0 -8V8" />
            <path className="ph-ring" d="M-8 0H8M0 -8V8" />
          </g>
        </svg>
      ) : null}
    </>
  );
}
