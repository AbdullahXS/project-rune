import { validateDocument } from "@rune/document";
import { beforeEach, describe, expect, it } from "vitest";
import { BLANK, buildProject } from "../features/projects/project-builder.ts";
import { createEditorStore } from "../store/editor-store.ts";
import { markFresh } from "./fresh.ts";
import { mainDrawing, openInWorkspace } from "./opening.ts";
import { WORKSPACES, type WorkspaceId, workspaceInfo, workspaceOf } from "./registry.ts";
import { switchWorkspace } from "./switching.ts";
import { resetWorkspaceView, workspaceView } from "./view-state.ts";

async function project(id: WorkspaceId, templateId: string = BLANK, fresh = true) {
  const doc = await buildProject({
    workspace: id,
    kind: workspaceInfo(id)!.kind,
    templateId,
    name: "P",
    size: { width: 1200, height: 900 },
  });
  if (fresh) markFresh(doc.id);
  const store = createEditorStore({ doc, save: async () => {} });
  openInWorkspace(store);
  return store;
}
beforeEach(resetWorkspaceView);

describe("opening", () => {
  it("opens films in their composition, every time", async () => {
    for (const id of ["video", "motion", "three-d"] as const) {
      const store = await project(id, BLANK, false);
      expect(store.getState().compositionId, id).toBe(
        Object.keys(store.getState().doc.compositions ?? {})[0],
      );
      store.dispose();
    }
  });
  it("puts the pen in hand for a new logo or illustration, and only then", async () => {
    for (const [id, template] of [
      ["logo", BLANK],
      ["logo", "gfx-logo-monogram"],
      ["illustration", "gfx-art-landscape"],
    ] as const) {
      const made = await project(id, template);
      const { doc, vectorAssetId } = made.getState();
      expect(vectorAssetId).toBe(mainDrawing(doc));
      expect(vectorAssetId).not.toBeNull();
      made.dispose();
    }
    const again = await project("logo", BLANK, false);
    expect(again.getState().vectorAssetId).toBeNull();
    again.dispose();
  });
  it("asks for a picture where there is none", async () => {
    (await project("photo", BLANK, false)).dispose();
    expect(workspaceView.getState().dialog).toBe("photo");
  });
});

describe("switching", () => {
  it("reaches every workspace in one step, keeps the content and comes back", async () => {
    const store = await project("print", "gfx-launch");
    const before = store.getState().doc;
    for (const { id, kind, opens } of WORKSPACES) {
      if (id === "print") continue;
      expect(await switchWorkspace(store, id)).toBeNull();
      const { doc, history, compositionId } = store.getState();
      expect(workspaceOf(doc).id).toBe(id);
      expect(doc.meta.kind).toBe(kind);
      expect(validateDocument(doc)).toMatchObject({ ok: true });
      expect(Object.keys(doc.nodes)).toEqual(Object.keys(before.nodes));
      expect(Boolean(compositionId)).toBe(opens === "composition" || opens === "scene");
      expect(history.past.length).toBe(1);
      store.getState().undo();
      expect(store.getState().doc.meta).toMatchObject({ workspace: "print", kind: "graphic" });
      expect(store.getState().doc.compositions ?? {}).toEqual({});
      expect(store.getState().compositionId).toBeNull();
    }
    store.dispose();
  });
  it("uses the film that is there", async () => {
    const store = await project("video");
    const film = store.getState().compositionId;
    await switchWorkspace(store, "social");
    expect(store.getState().compositionId).toBeNull();
    await switchWorkspace(store, "motion");
    expect(store.getState().compositionId).toBe(film);
    expect(Object.keys(store.getState().doc.compositions ?? {})).toHaveLength(1);
    store.dispose();
  });
});
