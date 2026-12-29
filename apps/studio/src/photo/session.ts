/** One open photo editor: what the worker reported, and how the person looks at and works on it. */
import type { Brush, Histogram, Placing, Point, Rect } from "@rune/raster/settings";
import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";
import { type Ants, PhotoClient } from "./client.ts";
import type { PhotoState } from "./protocol.ts";
import {
  type BrushTool,
  isBrushTool,
  type Options,
  START_BRUSHES,
  START_OPTIONS,
  type ToolId,
} from "./tools.ts";

export interface View {
  zoom: number;
  /** Where the picture's corner lies, in screen pixels. */
  x: number;
  y: number;
}
/** What is being drawn but not yet done, in picture pixels. */
export type Draft =
  | { kind: "path"; points: Point[]; hot?: Point | undefined }
  | { kind: "rectangle" | "ellipse"; rect: Rect }
  | { kind: "line"; from: Point; to: Point };
export interface Free {
  cx: number;
  cy: number;
  sx: number;
  sy: number;
  angle: number;
}
export interface Transforming {
  from: Rect;
  mode: "free" | "perspective" | "warp";
  free: Free;
  /** Four corners, or the sixteen points of a warp. */
  points: Point[];
}
export interface Cropping {
  rect: Rect;
  angle: number;
}

export interface PhotoView {
  photo: PhotoState | null;
  thumbs: ReadonlyMap<string, ImageBitmap>;
  histogram: Histogram | null;
  ants: Ants | null;
  busy: boolean;
  /** Share done of a long piece of work, or null. */
  progress: number | null;
  notice: string | null;
  /** The worker is gone; nothing more can be done here. */
  lost: boolean;
  tool: ToolId;
  brushes: Record<BrushTool, Brush>;
  front: string;
  back: string;
  options: Options;
  view: View;
  size: { width: number; height: number };
  compare: boolean;
  draft: Draft | null;
  transforming: Transforming | null;
  cropping: Cropping | null;
  /** Where clone and heal copy from. */
  source: Point | null;
  /** Colours picked with the colour range tool. */
  picked: [number, number, number][];
  refining: string | null;
  /** A text layer that was just made, or opened to be written in. */
  writing: string | null;
}

const START: PhotoView = {
  photo: null,
  thumbs: new Map(),
  histogram: null,
  ants: null,
  busy: true,
  progress: null,
  notice: null,
  lost: false,
  tool: "move",
  brushes: START_BRUSHES,
  front: "#000000",
  back: "#ffffff",
  options: START_OPTIONS,
  view: { zoom: 1, x: 0, y: 0 },
  size: { width: 0, height: 0 },
  compare: false,
  draft: null,
  transforming: null,
  cropping: null,
  source: null,
  picked: [],
  refining: null,
  writing: null,
};

export interface Session {
  view: StoreApi<PhotoView>;
  client: PhotoClient;
  /** Runs a call and shows what went wrong; tells whether it worked. */
  attempt(work: Promise<unknown>): Promise<boolean>;
  setView(view: View): void;
  /** Around a point of the screen, by default the middle. */
  zoomTo(zoom: number, at?: Point): void;
  fit(): void;
  setTool(tool: ToolId): void;
  setBrush(patch: Partial<Brush>): void;
  setOptions(patch: Partial<Options>): void;
  /** The text tool at a place; what it does needs the fonts of the project (PhotoEditor.tsx). */
  write(at: Point): void;
  close(): void;
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 32;

export function createSession(): Session {
  const view = createStore<PhotoView>(() => ({ ...START }));
  const { getState: get, setState: set } = view;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const client = new PhotoClient({
    state(photo) {
      const before = get().photo;
      set({ photo });
      // A cropped or turned picture is looked at whole again.
      const deeper = before && before.inside.length !== photo.inside.length;
      if (deeper) set({ transforming: null, cropping: null, draft: null });
      if (deeper || (before && (before.width !== photo.width || before.height !== photo.height)))
        session.fit();
    },
    thumb(key, picture) {
      const thumbs = new Map(get().thumbs);
      thumbs.get(key)?.close();
      thumbs.set(key, picture);
      set({ thumbs });
    },
    histogram: (histogram) => set({ histogram }),
    ants: (ants) => set({ ants }),
    progress: (share) => set({ progress: share < 1 ? share : null }),
    busy(on) {
      if (on !== get().busy) set({ busy: on, ...(!on && { progress: null }) });
    },
    problem: (notice, lost) => {
      clearTimeout(quiet);
      set({ notice, ...(lost && { lost }) });
      if (!lost) quiet = setTimeout(() => set({ notice: null }), 6000);
    },
  });

  const session: Session = {
    view,
    client,
    async attempt(work) {
      set({ notice: null });
      try {
        await work;
        return true;
      } catch (e) {
        if (!get().lost) {
          clearTimeout(quiet);
          set({ notice: (e as Error).message });
          quiet = setTimeout(() => set({ notice: null }), 6000);
        }
        return false;
      }
    },
    setView(next) {
      const { size, photo } = get();
      if (!photo || !size.width) return;
      // Some of the picture always stays in sight.
      const w = photo.width * next.zoom;
      const h = photo.height * next.zoom;
      const keep = 48;
      const x = Math.max(keep - w, Math.min(size.width - keep, next.x));
      const y = Math.max(keep - h, Math.min(size.height - keep, next.y));
      const now = { zoom: next.zoom, x, y };
      set({ view: now });
      client.view({ ...now, ...size, ratio: window.devicePixelRatio || 1 });
    },
    zoomTo(zoom, at) {
      const { view: now, size } = get();
      const p = at ?? { x: size.width / 2, y: size.height / 2 };
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
      const k = next / now.zoom;
      session.setView({ zoom: next, x: p.x - (p.x - now.x) * k, y: p.y - (p.y - now.y) * k });
    },
    fit() {
      const { size, photo } = get();
      if (!photo || !size.width) return;
      const pad = 24;
      const zoom = Math.max(
        MIN_ZOOM,
        Math.min(
          (size.width - pad * 2) / photo.width,
          (size.height - pad * 2) / photo.height,
          // Small pictures are not blown up beyond what can be judged.
          4,
        ),
      );
      session.setView({
        zoom,
        x: (size.width - photo.width * zoom) / 2,
        y: (size.height - photo.height * zoom) / 2,
      });
    },
    setTool(tool) {
      if (get().tool !== tool) set({ tool, draft: null, picked: [] });
    },
    setBrush(patch) {
      const { tool, brushes } = get();
      if (isBrushTool(tool))
        set({ brushes: { ...brushes, [tool]: { ...brushes[tool], ...patch } } });
    },
    write: () => {},
    setOptions: (patch) => set({ options: { ...get().options, ...patch } }),
    close() {
      clearTimeout(quiet);
      client.close();
      for (const t of get().thumbs.values()) t.close();
    },
  };
  return session;
}

export const SessionContext = createContext<Session | null>(null);
export function usePhotoSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("Outside the photo editor");
  return session;
}
export const useView = <T>(pick: (v: PhotoView) => T): T => useStore(usePhotoSession().view, pick);
export const useActive = () =>
  useView((v) => v.photo?.layers.find((l) => l.id === v.photo?.active));

let made = 0;
/** One name per gesture, so that a whole drag is one step in the history. */
export const gestureKey = (about: string) => `${about}#${++made}`;
