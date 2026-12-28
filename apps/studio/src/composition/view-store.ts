import type { RuneDocument } from "@rune/document";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { CutTool, Edge } from "./film/cut.ts";
import type { TrackMark } from "./film/track.ts";

/** What is looked at and picked. None of it is part of the project or of undo. */

export interface KeyRef {
  layerId: string;
  path: string;
  t: number;
}
export interface PropRef {
  layerId: string;
  path: string;
}
/** Which property rows a twirled-open layer shows. */
export type Shown = "all" | "animated" | string[];
export type Quality = "auto" | "full" | "half" | "quarter";

/** `select` only picks; the others show handles too. */
export type SceneTool = "select" | "move" | "rotate" | "scale";
/** A free camera: the point it looks at, how far away it is, and its angles in degrees. */
export interface SceneOrbit {
  /** The scene layer it was begun for. Another layer is seen as it will be exported. */
  layerId: string;
  target: [number, number, number];
  distance: number;
  yaw: number;
  pitch: number;
  /** Of a picture as large as the composition on the stage; a larger stage only shows more. */
  lens: number;
  /** Seen straight at an axis, without perspective. */
  flat?: boolean;
}
/** What a drag of a handle does right now, in words beside the pointer. */
export interface SceneLive {
  text: string;
  /** Pixels of the stage. */
  at: [number, number];
  /** The handle held, which stays while the others step back. */
  handle: string;
}

export interface ViewState {
  compositionId: string;
  time: number;
  playing: boolean;
  /** Where playback began; panels that must not redraw each frame read this meanwhile. */
  playStart: number;
  loop: boolean;
  /** Selected layers; the last one is primary. */
  layers: string[];
  keys: KeyRef[];
  /** Picked objects of the 3D scene shown by the primary layer; the last one is primary. */
  objects: string[];
  /** The one of them whose points are being edited. */
  meshEdit: string | null;
  /** Material of that scene shown in the inspector; null shows the picked object. */
  material: string | null;
  /** What dragging a picked object's handles does. */
  tool: SceneTool;
  /** Looking at the scene from somewhere else than its camera. Never rendered or exported. */
  orbit: SceneOrbit | null;
  /** Size of the stage in pixels, and how large a composition pixel is when it is fitted into it. */
  stage: { width: number; height: number; fit: number };
  /** The measured floor of the free view. */
  floor: boolean;
  /** Handles go in steps without a key held; the key then lets them go freely. */
  snap: boolean;
  /** Arrows and rings follow the object's own turn instead of the scene. */
  ownAxes: boolean;
  /** The object under the pointer. */
  hover: string | null;
  live: SceneLive | null;
  /** Property picked by name, for the curve editor. */
  props: PropRef[];
  /** Selected vertex of the path being edited. */
  point: number | null;
  /** Mask or shape path being edited on the stage. */
  pathEdit: PropRef | null;
  open: Record<string, Shown | undefined>;
  /** Cutting tool in hand, the edge its keys move, and the frames of a drag under way. */
  cut: CutTool;
  cutEdge: Edge;
  cutBy: number | null;
  /** The curve editor shows speeds instead of values. */
  speeds: boolean;
  /** The point of footage being picked for tracking. */
  track: TrackMark | null;
  /** The scopes are open. */
  scopes: boolean;
  /** The cameras of a multicam film are shown side by side. */
  angles: boolean;
  /** How far the cameras' sound has been aligned, 0 to 1; null when not at it. */
  syncing: number | null;
  /** Number of the subtitle being worked on, in the primary layer. */
  cue: number | null;
  /** Timeline zoom in pixels per second; 0 means fit the width. */
  pps: number;
  /** Time at the left edge of the timeline. */
  left: number;
  work: [number, number] | null;
  graph: boolean;
  /** What the right panel shows. */
  panel: "properties" | "presets";
  quality: Quality;
  /** Draw without the background, over a checkerboard. */
  grid: boolean;
  /** Stage pixels per composition pixel; 0 means fit. */
  zoom: number;
  pan: [number, number];
  /** The document as a drag would leave it. Drawn, never saved. */
  draft: RuneDocument | null;
  /** Pictures and fonts that are not on this device. */
  missing: string[];
  /** Why the last edit was refused, or what an import left out. */
  notice: string | null;
}

export interface ViewActions {
  setTime(t: number): void;
  play(on: boolean): void;
  selectLayers(ids: readonly string[]): void;
  toggleLayer(id: string): void;
  selectKeys(keys: KeyRef[], add?: boolean): void;
  show(layerId: string, shown: Shown | undefined): void;
  set(patch: Partial<ViewState>): void;
}

export type ViewStore = StoreApi<ViewState & ViewActions>;

export const sameKey = (a: KeyRef, b: KeyRef) =>
  a.layerId === b.layerId && a.path === b.path && Math.abs(a.t - b.t) < 1e-4;

export function createViewStore(compositionId: string): ViewStore {
  return createStore<ViewState & ViewActions>((set, get) => ({
    compositionId,
    time: 0,
    playing: false,
    playStart: 0,
    loop: true,
    layers: [],
    keys: [],
    objects: [],
    meshEdit: null,
    material: null,
    tool: "move",
    orbit: null,
    stage: { width: 800, height: 450, fit: 0.4 },
    floor: true,
    snap: false,
    ownAxes: false,
    hover: null,
    live: null,
    props: [],
    point: null,
    pathEdit: null,
    open: {},
    cut: "select",
    cutEdge: "end",
    cutBy: null,
    speeds: false,
    track: null,
    scopes: false,
    angles: true,
    syncing: null,
    cue: null,
    pps: 0,
    left: 0,
    work: null,
    graph: false,
    panel: "properties",
    quality: "auto",
    grid: false,
    zoom: 0,
    pan: [0, 0],
    draft: null,
    missing: [],
    notice: null,
    setTime: (time) => {
      if (time !== get().time) set({ time });
    },
    play: (playing) => set({ playing, playStart: get().time }),
    selectLayers: (ids) => {
      const layers = [...ids];
      const { pathEdit, keys, props, layers: before } = get();
      set({
        layers,
        ...(layers.at(-1) === before.at(-1)
          ? {}
          : { objects: [], meshEdit: null, material: null, hover: null, cue: null }),
        keys: keys.filter((k) => layers.includes(k.layerId)),
        props: props.filter((p) => layers.includes(p.layerId)),
        ...(pathEdit && !layers.includes(pathEdit.layerId) && { pathEdit: null, point: null }),
      });
    },
    toggleLayer: (id) => {
      const { layers, selectLayers } = get();
      selectLayers(layers.includes(id) ? layers.filter((l) => l !== id) : [...layers, id]);
    },
    selectKeys: (next, add) => {
      const keys = add ? [...get().keys] : [];
      for (const key of next) if (!keys.some((k) => sameKey(k, key))) keys.push(key);
      const layers = [...get().layers];
      for (const k of keys) if (!layers.includes(k.layerId)) layers.push(k.layerId);
      set({ keys, layers, props: [] });
    },
    show: (layerId, shown) => set({ open: { ...get().open, [layerId]: shown } }),
    set: (patch) => set(patch),
  }));
}
