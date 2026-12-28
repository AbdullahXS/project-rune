import { type Asset, checkIntegrity, DocumentSchema, type SceneObjectOf } from "@rune/document";
import { everything, layoutPieces, meshIssues, readObj, shape, unwrap, volume } from "@rune/mesh";
import { sceneAt } from "@rune/motion";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEditorStore, type EditorStore } from "../../store/editor-store.ts";
import { duplicateObjects } from "../scene/build.ts";
import { createSession, type Session } from "../session.ts";
import { sample } from "../testing.ts";
import { firstStep, runCommand, setMode } from "./commands.ts";
import { saveObjects } from "./save.ts";
import { linkStage } from "./stage-link.ts";
import {
  beginStep,
  changeLast,
  current,
  editMesh,
  meshState,
  pick,
  runStep,
  separatePicked,
  targetOf,
  writeMeshStep,
} from "./state.ts";
import { insertMesh } from "./testing.ts";

const files = new Map<string, Blob>();
const saved: { blob: Blob; name: string }[] = [];
vi.mock("../../platform/index.ts", () => ({
  getPlatform: () => ({
    files: {
      save: async (blob: Blob, name: string) => {
        saved.push({ blob, name });
      },
    },
    blobs: {
      put: async (bytes: Uint8Array<ArrayBuffer>) => {
        const hash = await crypto.subtle.digest("SHA-256", bytes);
        const sha256 = Buffer.from(hash).toString("hex");
        files.set(sha256, new Blob([bytes]));
        return { sha256 };
      },
      getFile: async (sha: string) => files.get(sha) ?? null,
    },
  }),
}));

let editor: EditorStore;
let session: Session;
const state = () => meshState(session).getState();
const past = () => editor.getState().history.past.length;
const doc = () => editor.getState().doc;
const mesh = () => {
  const now = current(session);
  if (!now) throw new Error("no mesh");
  return now.mesh;
};
const asset = () => targetOf(session)?.asset as Extract<Asset, { kind: "mesh" }>;
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  files.clear();
  const made = sample(["Card"]);
  editor = createEditorStore({ doc: made.doc, save: async () => {}, mode: "advanced" });
  editor.getState().openComposition(made.compId);
  session = createSession(editor, made.compId);
  const id = insertMesh(session, shape("box", [100, 100, 100]));
  editMesh(session, id);
});

describe("editing a mesh", () => {
  it("makes one undo step of a drag and stores the file under its real hash", async () => {
    pick(session, { mode: "face", ids: [0] });
    const from = past();
    const before = asset().storage.sha256;
    const gesture = beginStep(session, "Extrude");
    for (let d = 1; d <= 30; d++) gesture?.show({ kind: "extrude", distance: d, way: "together" });
    expect(volume(mesh())).toBeCloseTo(100 ** 3 + 30 * 100 ** 2, 0);
    gesture?.end();
    await settle();
    expect(past()).toBe(from + 1);
    expect(files.has(asset().storage.sha256)).toBe(true);
    expect(asset().stats.faces).toBe(mesh().faceCount);
    expect(meshIssues(mesh())).toEqual([]);
    expect(DocumentSchema.safeParse(doc()).success).toBe(true);
    expect(checkIntegrity(doc())).toEqual([]);

    editor.getState().undo();
    expect(asset().storage.sha256).toBe(before);
    expect(state().picked.ids).toEqual([0]);
    editor.getState().redo();
    expect(volume(mesh())).toBeCloseTo(1_300_000, 0);
  });

  it("leaves nothing behind when a drag is cancelled", () => {
    pick(session, { mode: "face", ids: [2] });
    const [from, before] = [past(), doc()];
    const gesture = beginStep(session, "Inset");
    gesture?.show({ kind: "inset", amount: 10, depth: 0, single: false });
    gesture?.cancel();
    expect(past()).toBe(from);
    expect(doc().assets).toEqual(before.assets);
    expect(state().shown).toBeNull();
  });

  it("changes the numbers of the last step without a second undo step", () => {
    pick(session, { mode: "face", ids: [0] });
    const from = past();
    runStep(session, { kind: "extrude", distance: 10, way: "together" });
    changeLast(session, { kind: "extrude", distance: 25, way: "together" });
    changeLast(session, { kind: "extrude", distance: 40, way: "together" });
    expect(past()).toBe(from + 1);
    expect(volume(mesh())).toBeCloseTo(1_400_000, 0);
    editor.getState().undo();
    expect(volume(mesh())).toBeCloseTo(1_000_000, 0);
    // Taken back: there is no last step whose numbers could change.
    expect(state().last).toBeNull();
  });

  it("gives a copy its own mesh as soon as one of the two is changed", () => {
    const target = targetOf(session);
    const scene = doc().scenes?.[target?.layer.props.sceneId ?? ""];
    if (!target || !scene) throw new Error("no scene");
    const { ops, ids } = duplicateObjects(target.layer, scene, [target.object.id]);
    expect(session.run(ops, "Duplicate")).toBeNull();
    const old = target.asset.id;
    pick(session, { mode: "face", ids: [0] });
    runStep(session, { kind: "delete" });
    const copy = doc().scenes?.[scene.id]?.objects[ids[0] ?? ""] as SceneObjectOf<"mesh">;
    expect(copy.assetId).toBe(old);
    expect(targetOf(session)?.object.assetId).not.toBe(old);
    expect(doc().assets[old]).toEqual(target.asset);
    expect(checkIntegrity(doc())).toEqual([]);
  });

  it("separates picked faces into an object in one step", () => {
    pick(session, { mode: "face", ids: [0, 1] });
    const from = past();
    separatePicked(session);
    expect(past()).toBe(from + 1);
    expect(mesh().faceCount).toBe(4);
    const { layer } = targetOf(session) as NonNullable<ReturnType<typeof targetOf>>;
    expect(doc().scenes?.[layer.props.sceneId]?.objectOrder.length).toBeGreaterThan(1);
    expect(checkIntegrity(doc())).toEqual([]);
  });

  it("says why a step is not possible and changes nothing", () => {
    pick(session, { mode: "face", ids: [] });
    const from = past();
    runStep(session, { kind: "extrude", distance: 10, way: "together" });
    expect(past()).toBe(from);
    expect(session.view.getState().notice).toMatch(/^Pick /);
  });

  it("starts every tool with values that fit the size of the mesh", () => {
    pick(session, everything(mesh(), "edge"));
    for (const tool of ["extrude", "inset", "bevel"] as const) {
      setMode(session, tool === "bevel" ? "edge" : "face");
      runCommand(session, "all");
      const step = firstStep(session, tool);
      if (!step) throw new Error("no step");
      const from = past();
      runStep(session, step);
      expect(past(), tool).toBe(from + 1);
      expect(meshIssues(mesh())).toEqual([]);
      editor.getState().undo();
    }
  });
});

describe("texture layout", () => {
  const laid = () => {
    const now = current(session);
    if (!now) throw new Error("no mesh");
    const sha256 = asset().storage.sha256;
    expect(writeMeshStep(session, "Unwrap", sha256, unwrap(now.mesh).mesh)).toBe(true);
    return sha256;
  };

  it("is written as one step, and not over a mesh that has changed since", () => {
    const from = past();
    const old = laid();
    expect(past()).toBe(from + 1);
    expect(mesh().uv).not.toBeNull();
    expect(writeMeshStep(session, "Unwrap", old, mesh())).toBe(false);
    expect(past()).toBe(from + 1);
  });

  it("moves, turns and scales whole pieces, whichever face of them is picked", () => {
    laid();
    const before = layoutPieces(mesh());
    const uv = Float32Array.from(mesh().uv ?? []);
    pick(session, { mode: "face", ids: [0] });
    runStep(session, { kind: "layout", by: [0.25, 0], turn: 0, scale: 1 });
    const own = before.home[0];
    for (let h = 0; h < mesh().cornerCount; h++) {
      const by = before.home[mesh().faceOf[h] ?? 0] === own ? 0.25 : 0;
      expect((mesh().uv?.[h * 2] ?? 0) - (uv[h * 2] ?? 0)).toBeCloseTo(by, 5);
    }
    expect(meshIssues(mesh())).toEqual([]);
  });
});

describe("saving a mesh as a file", () => {
  it("writes what is picked, in place, and says what a file cannot hold", async () => {
    const target = targetOf(session);
    const scene = doc().scenes?.[target?.layer.props.sceneId ?? ""];
    if (!target || !scene) throw new Error("no scene");
    const { id } = target.object;
    pick(session, { mode: "face", ids: [0] });
    runStep(session, { kind: "delete" });
    const open = mesh();
    linkStage(session, {
      renderer: {
        meshOf: () => ({
          mesh: open,
          surfaces: [{ type: "scene", material: target.object.materials[0] ?? "" }],
          opacity: 1,
          edgeAngle: 40,
        }),
      } as never,
      scene: () => sceneAt(doc(), scene, 0, { width: 100, height: 100 }),
    });
    for (const kind of ["glb", "obj", "stl"] as const) {
      await saveObjects(session, target.layer.id, scene, [id], kind);
    }
    expect(saved.map((f) => f.name)).toEqual(["Body.glb", "Body.obj", "Body.stl"]);
    expect(session.view.getState().notice).toMatch(/holes/);
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(saved[1]?.blob as Blob);
    });
    const back = readObj(new Uint8Array(bytes));
    expect(back.mesh.faceCount).toBe(5);
    expect(back.mesh.pointCount).toBe(8);
  });
});
