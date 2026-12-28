import {
  createId,
  type LayerOf,
  type MeshAsset,
  type Operation,
  type RuneDocument,
  type SceneObjectOf,
} from "@rune/document";
import { facesOf, type Mesh, MeshError, nothing, type Picked } from "@rune/mesh";
import { createStore, type StoreApi } from "zustand/vanilla";
import { reportError } from "../../engine/errors.ts";
import { sceneOf } from "../scene/bind.ts";
import type { Drag, Session } from "../session.ts";
import { failed, separateOps } from "./convert.ts";
import { draftStorage, loadMesh, meshStorage } from "./files.ts";
import { liveMesh } from "./live.ts";
import { applyStep, STEP_NAMES, type Step, type StepOf } from "./steps.ts";

/** What is picked in the mesh being edited, and with what tool. Not part of the project. */

export type MeshTool = "move" | "turn" | "scale" | "extrude" | "inset" | "bevel" | "loop";
export interface MeshState {
  picked: Picked;
  tool: MeshTool;
  /** How far around the picked points others follow. 0 is off. */
  reach: number;
  /** Picks what lies behind the surface too. */
  through: boolean;
  /** A gesture's mesh, shown instead of the stored one. */
  shown: { mesh: Mesh; picked: Picked } | null;
  /** The mesh last read from the device, so that views draw again. */
  version: string;
  /** A drag is going on: keys belong to it. */
  busy: boolean;
  /** The texture layout is open beside the stage. */
  layout: boolean;
  /** What the next step of each kind starts with. */
  options: Options;
  /** The last step, whose numbers can still be changed. */
  last: Last | null;
}
export interface Options {
  way: StepOf<"extrude">["way"];
  single: boolean;
  segments: number;
  profile: number;
  count: number;
}
interface Last {
  step: Step;
  before: { mesh: Mesh; picked: Picked };
  /** The mesh it gave. Once the object has another one, the step is history. */
  sha256: string;
  /** Its place in undo: changed in place while nothing came after it. */
  entry: unknown;
}

const stores = new WeakMap<Session, StoreApi<MeshState>>();
export function meshState(session: Session): StoreApi<MeshState> {
  let store = stores.get(session);
  if (!store) {
    const made = createStore<MeshState>(() => ({
      picked: nothing("face"),
      tool: "move",
      reach: 0,
      through: false,
      shown: null,
      last: null,
      version: "",
      busy: false,
      layout: false,
      options: { way: "together", single: false, segments: 1, profile: 0.5, count: 1 },
    }));
    store = made;
    stores.set(session, made);
    follow(session, made);
  }
  return store;
}

/** What was picked in each version of a mesh, so that undo brings it back with the shape. */
const pickedIn = new Map<string, Picked>();
function remember(sha256: string, picked: Picked) {
  pickedIn.delete(sha256);
  pickedIn.set(sha256, picked);
  if (pickedIn.size > 400) pickedIn.delete(pickedIn.keys().next().value as string);
}

export interface Target {
  layer: LayerOf<"scene">;
  object: SceneObjectOf<"mesh">;
  asset: MeshAsset;
}
/** The object being edited, if it is still there. */
export function targetOf(session: Session): Target | null {
  const { meshEdit, layers } = session.view.getState();
  if (!meshEdit) return null;
  const layer = session.comp().layers[layers.at(-1) ?? ""];
  const object = sceneOf(layer)?.objects[meshEdit];
  if (layer?.type !== "scene" || object?.type !== "mesh") return null;
  const asset = session.editor.getState().doc.assets[object.assetId];
  return asset?.kind === "mesh" ? { layer, object, asset } : null;
}

function follow(session: Session, store: StoreApi<MeshState>) {
  let sha = "";
  const check = () => {
    const { picked } = store.getState();
    const view = session.view.getState();
    if (!view.meshEdit) return;
    const target = targetOf(session);
    if (!target) {
      sha = "";
      store.setState({ shown: null, last: null, picked: nothing(picked.mode) });
      view.set({ meshEdit: null });
      return;
    }
    const now = target.asset.storage.sha256;
    if (now === sha) return;
    sha = now;
    // Far back in undo a mesh may have left memory.
    if (!liveMesh(now)) {
      void loadMesh(target.asset).then(
        (mesh) => mesh && store.setState({ version: now }),
        failed(session),
      );
    }
    const { last } = store.getState();
    store.setState({
      picked: pickedIn.get(now) ?? nothing(picked.mode),
      ...(last && last.sha256 !== now && { last: null }),
    });
  };
  session.editor.subscribe(check);
  session.view.subscribe((s, old) => {
    if (s.meshEdit !== old.meshEdit) sha = "";
    if (!s.meshEdit) return;
    // Another object was picked in the list.
    if (s.objects !== old.objects && s.objects.at(-1) !== s.meshEdit) s.set({ meshEdit: null });
    else if (s.layers !== old.layers || s.meshEdit !== old.meshEdit) check();
  });
}

export function pick(session: Session, picked: Picked) {
  const target = targetOf(session);
  if (target) remember(target.asset.storage.sha256, picked);
  meshState(session).setState({ picked });
}

/** Starts or ends working on the points of an object. */
export function editMesh(session: Session, objectId: string | null) {
  const store = meshState(session);
  const { mode } = store.getState().picked;
  store.setState({ picked: nothing(mode), shown: null, last: null });
  session.view.getState().set({
    meshEdit: objectId,
    ...(objectId && { objects: [objectId], material: null }),
  });
}

const isShared = (doc: RuneDocument, assetId: string) =>
  Object.values(doc.scenes ?? {})
    .flatMap((s) => Object.values(s.objects))
    .filter((o) => o.type === "mesh" && o.assetId === assetId).length > 1;

/** Other objects may show the same mesh: then this one gets its own from the first change on. */
function writeOps(doc: RuneDocument, target: Target, next: MeshAsset): Operation[] {
  if (next.id === target.asset.id) {
    return [{ type: "asset.replace", params: { asset: next } }];
  }
  return [
    ...(doc.assets[next.id] ? [] : [{ type: "asset.add", params: { asset: next } } as Operation]),
    {
      type: "object.set",
      params: {
        sceneId: target.layer.props.sceneId,
        objectId: target.object.id,
        path: "assetId",
        value: next.id,
      },
    },
  ];
}

export interface Gesture {
  before: { mesh: Mesh; picked: Picked };
  /** Shows the step from where the gesture began. */
  show(step: Step): void;
  /** One undo step with the last one shown, or nothing. */
  end(): void;
  cancel(): void;
}

/** What a person can do about it is said; anything else is a fault of ours. */
function attempt(session: Session, before: Last["before"], step: Step) {
  try {
    return applyStep(before.mesh, before.picked, step);
  } catch (error) {
    const notice =
      error instanceof MeshError ? error.message : reportError(error, "edit mesh").message;
    session.view.getState().set({ notice });
    return null;
  }
}

/** `also` are operations that belong to the same undo step. */
export function beginStep(session: Session, label: string, also: Operation[] = []): Gesture | null {
  const target = targetOf(session);
  const mesh = target && liveMesh(target.asset.storage.sha256);
  if (!target || !mesh || target.layer.locked || target.object.locked) return null;
  const store = meshState(session);
  const before = { mesh, picked: store.getState().picked };
  const doc = session.editor.getState().doc;
  const shared = isShared(doc, target.asset.id);
  const base: MeshAsset = shared ? { ...target.asset, id: createId("a") } : target.asset;
  session.view.getState().play(false);
  const drag: Drag = session.begin(label);
  let last: { step: Step; edited: { mesh: Mesh; picked: Picked } } | null = null;
  store.setState({ busy: true });
  const close = () => store.setState({ shown: null, busy: false });
  return {
    before,
    show(step) {
      const edited = attempt(session, before, step);
      if (!edited) return;
      last = { step, edited };
      drag.update([...also, ...writeOps(doc, target, { ...base, ...draftStorage(edited.mesh) })]);
      store.setState({ shown: edited });
    },
    end() {
      if (!last || last.edited.mesh === before.mesh) {
        drag.cancel();
        close();
        return;
      }
      const { step, edited } = last;
      const stored = meshStorage(edited.mesh, failed(session));
      const { sha256 } = stored.storage;
      remember(sha256, edited.picked);
      drag.update([...also, ...writeOps(doc, target, { ...base, ...stored })]);
      const refused = drag.commit();
      close();
      if (!refused)
        store.setState({
          last: { step, before, sha256, entry: session.editor.getState().history.past.at(-1) },
        });
    },
    cancel() {
      drag.cancel();
      close();
    },
  };
}

/** A step without a drag. */
export function runStep(session: Session, step: Step, also?: Operation[]): void {
  const gesture = beginStep(session, STEP_NAMES[step.kind], also);
  if (!gesture) return;
  gesture.show(step);
  gesture.end();
}

/** A mesh worked out elsewhere takes the place of the one it was made from, in one undo step. */
export function writeMeshStep(session: Session, label: string, from: string, mesh: Mesh): boolean {
  const target = targetOf(session);
  if (!target || target.asset.storage.sha256 !== from) return false;
  if (target.layer.locked || target.object.locked) return false;
  const { doc } = session.editor.getState();
  const stored = meshStorage(mesh, failed(session));
  const next: MeshAsset = {
    ...target.asset,
    ...(isShared(doc, target.asset.id) && { id: createId("a") }),
    ...stored,
  };
  remember(stored.storage.sha256, meshState(session).getState().picked);
  return session.run(writeOps(doc, target, next), label) === null;
}

/** The picked faces become an object of their own, in the same place. */
export function separatePicked(session: Session): void {
  const target = targetOf(session);
  const now = current(session);
  if (!target || !now || target.layer.locked || target.object.locked) return;
  const names = Object.values(sceneOf(target.layer)?.objects ?? {}).map((o) => o.name);
  const made = separateOps(session, target, now.mesh, facesOf(now.mesh, now.picked), names);
  if (!made) {
    session.view.getState().set({ notice: "Pick some of the faces first, not all." });
    return;
  }
  const { doc } = session.editor.getState();
  const shared = isShared(doc, target.asset.id);
  const next: MeshAsset = {
    ...target.asset,
    ...(shared && { id: createId("a") }),
    ...meshStorage(made.rest, failed(session)),
  };
  session.run([...made.ops, ...writeOps(doc, target, next)], "Separate");
}

/** Other numbers for the last step: it is taken back and done again, so undo still knows one. */
export function changeLast(session: Session, step: Step): void {
  const store = meshState(session);
  const { last } = store.getState();
  const target = targetOf(session);
  if (!last || !target || target.asset.storage.sha256 !== last.sha256) return;
  const edited = attempt(session, last.before, step);
  if (!edited) return;
  const { editor } = session;
  const newest = editor.getState().history.past.at(-1) === last.entry;
  const asset = target.asset;
  if (newest) editor.getState().undo();
  const now = targetOf(session);
  if (!now) return;
  const stored = meshStorage(edited.mesh, failed(session), newest);
  const { sha256 } = stored.storage;
  remember(sha256, edited.picked);
  session.run(writeOps(editor.getState().doc, now, { ...asset, ...stored }), STEP_NAMES[step.kind]);
  store.setState({
    last: { step, before: last.before, sha256, entry: editor.getState().history.past.at(-1) },
    picked: edited.picked,
  });
}

/** The mesh being edited as it is shown now, with what is picked in it. */
export function current(session: Session): { mesh: Mesh; picked: Picked } | null {
  const { shown, picked } = meshState(session).getState();
  if (shown) return shown;
  const target = targetOf(session);
  const mesh = target && liveMesh(target.asset.storage.sha256);
  return mesh ? { mesh, picked } : null;
}
