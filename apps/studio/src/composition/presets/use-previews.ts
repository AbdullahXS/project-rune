import type { Renderer } from "@rune/render";
import { useEffect, useMemo, useRef } from "react";
import { reportError } from "../../engine/errors.ts";
import { renderAssets } from "../assets.ts";
import { useSession } from "../context.tsx";
import { loadEngine } from "../engine.ts";
import type { Preview } from "./preview.ts";

/**
 * Plays the previews on screen with one renderer of their own: a few milliseconds a frame, each
 * tile in turn, nothing while the stage plays or a hand is dragging, and still pictures when
 * motion is to be reduced.
 */

const BUDGET = 8;
const INTERVAL = 33;

interface Tile {
  canvas: HTMLCanvasElement;
  preview(): Promise<Preview | null>;
  visible: boolean;
  made?: Preview | null;
  making?: boolean;
  still?: boolean;
}

export interface Previews {
  /** Draws into `canvas` while it is on screen. Returns how to stop. */
  watch(canvas: HTMLCanvasElement, preview: () => Promise<Preview | null>): () => void;
}

export function usePreviews(): Previews {
  const session = useSession();
  const tiles = useRef(new Map<Element, Tile>());
  const observer = useRef<IntersectionObserver | null>(null);
  const wake = useRef(() => {});

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const assets = renderAssets(() => session.editor.getState().doc);
    const canvas = document.createElement("canvas");
    let renderer: Renderer | null = null;
    let gone = false;
    let frame = 0;
    let drawnAt = 0;
    let turn = 0;
    const started = performance.now();

    const make = async (tile: Tile) => {
      tile.making = true;
      try {
        const made = await tile.preview();
        if (gone || !renderer) return;
        if (made) {
          renderer.setDocument(made.doc);
          await renderer.prepare(made.compId);
        }
        tile.made = made;
        tile.still = false;
      } catch (error) {
        tile.made = null;
        reportError(error, "preset preview");
      } finally {
        tile.making = false;
        schedule();
      }
    };

    const draw = (tile: Tile, preview: Preview, now: number) => {
      if (!renderer) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.round(tile.canvas.clientWidth * dpr);
      if (width < 2) return;
      const scale = Math.min(1, width / preview.width);
      const comp = preview.doc.compositions?.[preview.compId];
      if (!comp) return;
      const last = preview.period - 1 / comp.fps;
      const time =
        reduced?.matches || preview.still
          ? preview.rest
          : ((now - started) / 1000) % preview.period;
      renderer.setDocument(preview.doc);
      renderer.render(preview.compId, Math.max(0, Math.min(last, time)), { scale, samples: 0 });
      tile.canvas.width = canvas.width;
      tile.canvas.height = canvas.height;
      tile.canvas.getContext("2d")?.drawImage(canvas, 0, 0);
      tile.canvas.dataset.drawn = "";
      tile.still = true;
    };

    const tick = (now: number) => {
      frame = 0;
      if (gone || !renderer) return;
      const state = session.view.getState();
      const shown = [...tiles.current.values()].filter((t) => t.visible);
      if (!shown.length) return;
      const busy = state.playing || state.draft !== null || document.hidden;
      if (!busy && now - drawnAt >= INTERVAL) {
        drawnAt = now;
        const unmade = shown.find((t) => t.made === undefined);
        if (unmade && !shown.some((t) => t.making)) void make(unmade);
        const start = performance.now();
        const ready = shown.filter(
          (t) => t.made && !(t.still && (reduced?.matches || t.made.still)),
        );
        for (let i = 0; i < ready.length; i++) {
          const tile = ready[turn++ % ready.length] as Tile;
          try {
            draw(tile, tile.made as Preview, now);
          } catch (error) {
            tile.made = null;
            reportError(error, "preset preview");
          }
          if (performance.now() - start > BUDGET) break;
        }
        // Still pictures need no clock once every tile has one.
        const done = (t: Tile) =>
          t.made === null || (t.still && (reduced?.matches || t.made?.still));
        if (shown.every(done)) return;
      }
      schedule();
    };
    const schedule = () => {
      if (!frame && !gone) frame = requestAnimationFrame(tick);
    };
    wake.current = schedule;

    const off = session.view.subscribe((s, old) => {
      if (s.playing !== old.playing || s.draft !== old.draft) schedule();
    });
    document.addEventListener("visibilitychange", schedule);
    reduced?.addEventListener?.("change", schedule);
    void loadEngine()
      .then((engine) => {
        if (gone) return;
        renderer = engine.createRenderer({ canvas, assets });
        schedule();
      })
      .catch((error) => reportError(error, "preset preview"));

    return () => {
      gone = true;
      off();
      document.removeEventListener("visibilitychange", schedule);
      reduced?.removeEventListener?.("change", schedule);
      cancelAnimationFrame(frame);
      renderer?.dispose();
    };
  }, [session]);

  useEffect(() => () => observer.current?.disconnect(), []);

  return useMemo<Previews>(
    () => ({
      watch(canvas, preview) {
        observer.current ??=
          typeof IntersectionObserver === "undefined"
            ? null
            : new IntersectionObserver((entries) => {
                for (const entry of entries) {
                  const tile = tiles.current.get(entry.target);
                  if (tile) tile.visible = entry.isIntersecting;
                }
                wake.current();
              });
        tiles.current.set(canvas, { canvas, preview, visible: !observer.current });
        observer.current?.observe(canvas);
        wake.current();
        return () => {
          observer.current?.unobserve(canvas);
          tiles.current.delete(canvas);
        };
      },
    }),
    [],
  );
}
