/** Puts an asset of any kind into a film: onto the timeline, the picture or into its 3D scene. */
import { type Asset, createEffect, createLayer, type Layer, type Operation } from "@rune/document";
import { snapToFrame } from "@rune/motion";
import { nextName, setOp } from "../composition/edits.ts";
import { activeScene } from "../composition/scene/active.ts";
import { assetOps } from "../composition/scene/build.ts";
import { insert3d } from "../composition/scene/SceneInsert.tsx";
import type { Session } from "../composition/session.ts";
import { getPlatform } from "../platform/index.ts";

/** Fonts are chosen in the text itself. */
export const goesInFilm = (asset: Asset) => asset.kind !== "font";

export interface FilmSpot {
  /** Seconds; the playhead when it is not given. */
  time?: number;
  /** Where its middle goes, in pixels of the film. */
  at?: [number, number];
}

/** Returns why it was refused, or null. */
export async function placeInFilm(
  session: Session,
  asset: Asset,
  { time, at }: FilmSpot = {},
): Promise<string | null> {
  switch (asset.kind) {
    case "image":
    case "vector":
    case "video":
    case "audio":
      return addLayerOf(session, asset, time, at);
    case "model":
      return insert3d(session, { type: "model", asset });
    case "mesh": {
      const file = await getPlatform().blobs.getFile(asset.storage.sha256);
      if (!file) return `${asset.name} is not on this device.`;
      const { bounds, readMesh } = await import("@rune/mesh");
      const mesh = readMesh(new Uint8Array(await file.arrayBuffer()));
      const { min, max } = bounds(mesh);
      const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as const;
      const count = Math.min(64, mesh.material.reduce((most, m) => Math.max(most, m), 0) + 1);
      const materials = Array.from({ length: count }, (_, i) =>
        count === 1 ? "Material" : `Material ${i + 1}`,
      );
      return insert3d(session, { type: "mesh", asset, size, materials });
    }
    case "environment": {
      const comp = session.comp();
      const layer = activeScene(comp, session.view.getState());
      if (!layer) return refuse(session, "A light needs a 3D layer. Add or pick one first.");
      return session.run(
        [
          ...assetOps(session.editor.getState().doc, asset),
          setOp(comp, layer.id, "scene/-/environment.source", { kind: "asset", assetId: asset.id }),
        ],
        "Environment",
      );
    }
    case "look":
      return addLook(session, asset);
    default:
      return refuse(session, "A font is chosen in the text it is for.");
  }
}

function refuse(session: Session, notice: string) {
  session.view.getState().set({ notice });
  return notice;
}

type Shown = Extract<Asset, { kind: "image" | "vector" | "video" | "audio" }>;

function addLayerOf(session: Session, asset: Shown, time?: number, at?: [number, number]) {
  const comp = session.comp();
  const view = session.view.getState();
  const frame = 1 / comp.fps;
  const start = snapToFrame(
    Math.max(0, Math.min(time ?? view.time, comp.duration - frame)),
    comp.fps,
  );
  const span =
    asset.kind === "video" || asset.kind === "audio"
      ? // At least a frame, and never past the last whole frame of the file.
        Math.max(1, Math.floor(asset.storage.duration * comp.fps + 1e-3)) * frame
      : null;
  const [w, h] =
    asset.kind === "vector"
      ? [asset.viewBox[2], asset.viewBox[3]]
      : asset.kind === "audio"
        ? [1, 1]
        : [asset.storage.width, asset.storage.height];
  const k = Math.min(1, comp.width / (w || 1), comp.height / (h || 1));
  const layer = createLayer(comp, asset.kind, {
    name: nextName(comp, asset.name.slice(0, 120)),
    // A picture put on the timeline begins there; one added by a press shows from beginning to end.
    ...(span !== null
      ? { start, end: snapToFrame(start + span, comp.fps) }
      : time !== undefined && { start, end: comp.duration }),
    props: { assetId: asset.id } as never,
    ...(asset.kind !== "audio" && {
      transform: { scale: { v: [k, k] }, ...(at && { position: { v: at } }) },
    }),
  }) as Layer;
  const above = view.layers.at(-1);
  // Sound has no place in the picture: it goes below everything.
  const index =
    asset.kind === "audio"
      ? 0
      : above
        ? comp.layerOrder.indexOf(above) + 1
        : comp.layerOrder.length;
  const error = session.run(
    [
      ...assetOps(session.editor.getState().doc, asset),
      { type: "layer.add", params: { compositionId: comp.id, layers: [layer], index } },
    ],
    `Add ${layer.name}`,
  );
  if (!error) view.selectLayers([layer.id]);
  return error;
}

/** On the picked layer, in place of the look it has; with nothing picked, over everything. */
function addLook(session: Session, asset: Extract<Asset, { kind: "look" }>) {
  const comp = session.comp();
  const view = session.view.getState();
  const ops: Operation[] = assetOps(session.editor.getState().doc, asset);
  const effect = createEffect("look", { lut: asset.id } as never);
  const picked = comp.layers[view.layers.at(-1) ?? ""];
  if (picked && picked.type !== "audio" && picked.type !== "null") {
    const others = picked.effects.filter((e) => e.type !== "look");
    return session.run(
      [...ops, setOp(comp, picked.id, "effects", [...others, effect])],
      `Look: ${asset.name}`,
    );
  }
  const layer = createLayer(comp, "adjustment", {
    name: nextName(comp, asset.name.slice(0, 120)),
    effects: [effect],
  }) as Layer;
  const error = session.run(
    [...ops, { type: "layer.add", params: { compositionId: comp.id, layers: [layer] } }],
    `Look: ${asset.name}`,
  );
  if (!error) view.selectLayers([layer.id]);
  return error;
}
