/** Ray tracing in the export dialog: its settings, and the picture as it grows. */
import { compositionContents, type RuneDocument } from "@rune/document";
import type { ExportQuality, TraceOptions } from "@rune/render";
import { useCallback, useRef, useState } from "react";

/** Rays per pixel: the same numbers as `TRACE_SAMPLES`, which the page must not load an engine for. */
const RAYS: Record<ExportQuality, number> = { standard: 64, high: 256, master: 1024 };
const QUALITY: Record<ExportQuality, string> = {
  standard: "Standard",
  high: "High",
  master: "Master",
};

export interface RayTracing {
  /** The composition shows a 3D scene. */
  possible: boolean;
  on: boolean;
  quality: ExportQuality;
  clean: boolean;
  /** Names of scenes that are drawn the usual way all the same. */
  without: string[];
  change(to: Partial<Pick<RayTracing, "on" | "quality" | "clean">>): void;
  /** What to hand to an export. */
  request: () => { traced?: TraceOptions; onPreview?: (picture: ImageBitmap) => void };
  canvas: (el: HTMLCanvasElement | null) => void;
}

export function useRayTracing(doc: RuneDocument, compositionId: string): RayTracing {
  const [set, setSet] = useState({ on: false, quality: "high" as ExportQuality, clean: true });
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const hold = useCallback((el: HTMLCanvasElement | null) => {
    canvas.current = el;
  }, []);
  const scenes = [...compositionContents(doc, compositionId).scenes].flatMap(
    (id) => doc.scenes?.[id] ?? [],
  );
  const possible = scenes.length > 0;
  return {
    ...set,
    possible,
    without: scenes.filter((s) => s.haze).map((s) => s.name),
    change: (to) => setSet((old) => ({ ...old, ...to })),
    request: () =>
      possible && set.on
        ? {
            traced: { samples: RAYS[set.quality], clean: set.clean },
            onPreview(picture) {
              const el = canvas.current;
              if (el) {
                el.width = picture.width;
                el.height = picture.height;
                el.getContext("2d")?.drawImage(picture, 0, 0);
              }
              picture.close();
            },
          }
        : {},
    canvas: hold,
  };
}

export function RayTracingFields({ rays, working }: { rays: RayTracing; working: boolean }) {
  if (!rays.possible) return null;
  return (
    <>
      <label className="comp-line">
        <span>Ray tracing</span>
        <input
          type="checkbox"
          checked={rays.on}
          disabled={working}
          onChange={(e) => rays.change({ on: e.target.checked })}
        />
      </label>
      {rays.on ? (
        <>
          <label className="comp-line">
            <span>Quality</span>
            <select
              className="input"
              aria-label="Ray tracing quality"
              value={rays.quality}
              disabled={working}
              onChange={(e) => rays.change({ quality: e.target.value as ExportQuality })}
            >
              {(Object.keys(QUALITY) as ExportQuality[]).map((q) => (
                <option key={q} value={q}>
                  {`${QUALITY[q]} · ${RAYS[q]} rays`}
                </option>
              ))}
            </select>
          </label>
          <label className="comp-line">
            <span>Remove grain</span>
            <input
              type="checkbox"
              checked={rays.clean}
              disabled={working}
              onChange={(e) => rays.change({ clean: e.target.checked })}
            />
          </label>
          {rays.without.length ? (
            <p className="comp-loses">
              {`Drawn without ray tracing because of haze: ${rays.without.join(", ")}`}
            </p>
          ) : null}
          {working ? (
            <canvas
              ref={rays.canvas}
              className="comp-rays"
              aria-label="Picture so far"
              role="img"
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}
