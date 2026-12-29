import {
  type CameraMovement,
  type Composition,
  createLayer,
  type Layer,
  type LayerOf,
  type Operation,
  packCameraPath,
  type RuneDocument,
} from "@rune/document";
import { frameAt } from "@rune/motion";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { copy, paste } from "../actions.ts";
import { duplicateComposition } from "../composition-commands.ts";
import { duplicateLayers, removeLayers, splitLayers } from "../edits.ts";
import { createSession, type Session } from "../session.ts";
import { sample } from "../testing.ts";
import { cutTo, makeMulticam } from "./multicam.ts";
import { runStabilise, usedStretch } from "./stabilise.ts";
import type { StabiliseJob } from "./stabilise.worker.ts";

vi.mock("../../platform/index.ts", () => ({
  getPlatform: () => ({ blobs: { getFile: async () => new Blob(["film"]) } }),
}));
afterEach(() => vi.unstubAllGlobals());

const clip = (props: object, end = 4) => {
  const made = sample(["A"]);
  const comp = made.doc.compositions?.[made.compId];
  if (!comp) throw new Error("missing");
  return createLayer(comp, "video", {
    start: 0,
    end,
    props: { assetId: "a_abcdefgh", ...props },
  }) as LayerOf<"video">;
};

describe("what stabilising looks at", () => {
  it("is the stretch of the file the clip plays", () => {
    expect(usedStretch(clip({ offset: 2, speed: 2 }), 60)).toEqual([2, 10]);
    expect(usedStretch(clip({ offset: 8 }), 10)).toEqual([8, 10]);
    expect(usedStretch(clip({ offset: 8, loop: true }), 10)).toEqual([0, 10]);
  });

  it("is no more than a project can hold the movement of", async () => {
    const layer = clip({}, 1500);
    const doc = {
      assets: {
        a_abcdefgh: { id: "a_abcdefgh", kind: "video", storage: { duration: 1500, fps: 30 } },
      },
    };
    const session = {
      comp: () => ({ layers: { [layer.id]: layer } }),
      editor: { getState: () => ({ doc }) },
    } as unknown as Session;
    expect(await runStabilise(session, layer.id, () => {}).done).toMatch(/parts of 22 minutes/);
  });
});

const FPS = 30;
const round = (v: number, by: number) => Math.round(v * by) / by;

/** A hand that shakes and wanders, from second `from` to `to` of a film, as it is measured. */
function handheld(from: number, to: number): CameraMovement {
  const count = Math.max(2, Math.round((to - from) * FPS));
  let seed = 7;
  const next = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 0x7fffffff - 0.5;
  };
  const list = (wide: number, by: number) => {
    let drift = 0;
    return Array.from({ length: count }, (_, i) => {
      const t = from + i / FPS;
      drift += next() * wide * 0.1;
      const hand = Math.sin(t * 2.1) + 0.4 * Math.sin(t * 9.7 + wide) + 0.15 * Math.sin(t * 31);
      return round(hand * wide + drift + next() * wide * 0.05, by);
    });
  };
  return {
    ...{ from, step: 1 / FPS, x: list(22, 100), y: list(15, 100) },
    ...{ angle: list(0.006, 1e5), scale: list(0.003, 1e5) },
  };
}

const footage = (duration: number) => ({
  ...{ id: FILM, kind: "video", name: "Film", origin: "upload" },
  storage: {
    ...{ key: "local/film", sha256: "a".repeat(64), mime: "video/mp4", bytes: 9 },
    ...{ width: 1920, height: 1080, duration, fps: FPS, hasAudio: true },
  },
});
const FILM = "a_film00000001";

/** One film with a clip for each stretch of time, on a timeline; measuring is done at once. */
function open(stretches: [start: number, end: number, offset: number][], duration = 60) {
  vi.stubGlobal(
    "Worker",
    class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      postMessage(job: StabiliseJob) {
        const path = packCameraPath(handheld(job.from, job.to));
        queueMicrotask(() => this.onmessage?.({ data: { path } }));
      }
      terminate() {}
    },
  );
  const made = sample(["A"]);
  const editor = createEditorStore({ doc: made.doc, save: async () => {} });
  const s = createSession(editor, made.compId);
  const clips = stretches.map(
    ([start, end, offset], i) =>
      createLayer(s.comp(), "video", {
        ...{ name: `Clip ${i + 1}`, start, end },
        props: { assetId: FILM, offset } as never,
      }) as Layer,
  );
  const refused = s.run(
    [
      { type: "composition.update", params: { compositionId: made.compId, set: { duration } } },
      { type: "asset.add", params: { asset: footage(duration) } },
      ...(clips.length
        ? [{ type: "layer.add", params: { compositionId: made.compId, layers: clips } }]
        : []),
    ] as Operation[],
    "Open",
  );
  if (refused) throw new Error(refused);
  const steady = async (id: string) => expect(await runStabilise(s, id, () => {}).done).toBeNull();
  return { s, editor, ids: clips.map((c) => c.id), steady };
}
const pathsOf = (doc: RuneDocument) => {
  const asset = doc.assets[FILM];
  return asset?.kind === "video" ? (asset.cameraPaths ?? {}) : {};
};
/** Where the picture of the topmost clip is at a moment. */
function shown(doc: RuneDocument, comp: Composition, t: number) {
  const content = frameAt(doc, comp, t).layers.at(-1)?.content;
  if (content?.type !== "video") throw new Error("no footage");
  return content.steady?.at(content.time);
}

describe("the camera path of a file", () => {
  it("is kept once, and nothing moves where a clip is cut", async () => {
    const { s, editor, ids, steady } = open([[0, 20, 5]]);
    await steady(ids[0] as string);
    const doc = () => editor.getState().doc;
    const moments = [0, 6.9, 7, 7.1, 12, 19.9];
    const before = moments.map((t) => shown(doc(), s.comp(), t));
    expect(before.every(Boolean)).toBe(true);
    const cut = splitLayers(s.comp(), ids, 7);
    expect(s.run(cut.ops, "Cut")).toBeNull();
    expect(s.run(duplicateLayers(s.comp(), [...ids, ...cut.ids]).ops, "Copy")).toBeNull();
    duplicateComposition(editor, s.comp().id);
    expect(Object.keys(doc().compositions ?? {})).toHaveLength(2);
    for (const comp of Object.values(doc().compositions ?? {})) {
      expect(moments.map((t) => shown(doc(), comp, t))).toEqual(before);
    }
    expect(Object.keys(pathsOf(doc()))).toHaveLength(1);
    // Pulled longer than what was looked at, the last of it goes on.
    const last = ids.concat(cut.ids).at(-1) as string;
    s.run(
      [
        {
          type: "layer.set",
          params: { compositionId: s.comp().id, layerId: last, path: "end", value: 30 },
        },
      ] as Operation[],
      "Trim",
    );
    expect(shown(doc(), { ...s.comp(), layerOrder: [last] }, 25)).toEqual(
      shown(doc(), { ...s.comp(), layerOrder: [last] }, 29),
    );
  });

  it("keeps the stretch of every clip when one is analysed again", async () => {
    const { s, editor, ids, steady } = open([
      [0, 10, 0],
      [10, 20, 40],
    ]);
    const [a, b] = ids as [string, string];
    await steady(a);
    await steady(b);
    const doc = () => editor.getState().doc;
    const pathOf = (id: string) => (s.comp().layers[id] as LayerOf<"video">).props.stabilise?.path;
    const [first, second] = [pathOf(a), pathOf(b)];
    expect(Object.keys(pathsOf(doc())).sort()).toEqual([first, second].sort());
    const other = [10, 15, 19].map((t) => shown(doc(), s.comp(), t));
    // The first clip now plays another part of the file.
    const set = (path: string, value: unknown) => ({
      type: "layer.set",
      params: { compositionId: s.comp().id, layerId: a, path, value },
    });
    s.run([set("props.stabilise.strength", 0.5), set("props.offset", 3)] as Operation[], "Slip");
    await steady(a);
    expect((s.comp().layers[a] as LayerOf<"video">).props.stabilise).toMatchObject({
      strength: 0.5,
    });
    expect([10, 15, 19].map((t) => shown(doc(), s.comp(), t))).toEqual(other);
    expect(Object.keys(pathsOf(doc())).sort()).toEqual([pathOf(a), second].sort());
    expect(pathOf(a)).not.toBe(first);
    editor.getState().undo();
    expect(Object.keys(pathsOf(doc())).sort()).toEqual([first, second].sort());
    editor.getState().redo();
    // The same stretch measured twice is the same path.
    const again = doc();
    await steady(a);
    expect(doc().assets).toEqual(again.assets);
  });

  it("comes back with a clip that is taken out and put in again", async () => {
    const { s, editor, ids, steady } = open([[0, 10, 0]]);
    await steady(ids[0] as string);
    const doc = () => editor.getState().doc;
    const [paths, before] = [pathsOf(doc()), shown(doc(), s.comp(), 5)];
    s.view.getState().selectLayers(ids);
    expect(copy(s)).toBe(true);
    s.run(removeLayers(s.comp(), ids), "Delete");
    expect(pathsOf(doc())).toEqual({});
    paste(s);
    expect(pathsOf(doc())).toEqual(paths);
    expect(shown(doc(), s.comp(), 5)).toEqual(before);
    // Another project with the same footage, as a copy of this one has.
    const there = open([]);
    paste(there.s);
    expect(pathsOf(there.editor.getState().doc)).toEqual(paths);
    expect(shown(there.editor.getState().doc, there.s.comp(), 5)).toEqual(before);
  });

  it("is shared by the cameras of a multicam film", async () => {
    const { s, editor, ids, steady } = open([
      [0, 20, 0],
      [0, 20, 0],
    ]);
    await steady(ids[0] as string);
    const { doc } = editor.getState();
    const made = makeMulticam(doc, s.comp(), ids, [0, 1]);
    expect(s.run(made.ops, "Multicam")).toBeNull();
    for (const [t, camera] of [
      [4, 2],
      [8, 1],
      [12, 2],
      [15, 1],
    ] as const) {
      expect(s.run(cutTo(s.comp(), t, camera).ops, "Cut")).toBeNull();
    }
    const now = editor.getState().doc;
    const users = Object.values(s.comp().layers).filter(
      (l) => l.type === "video" && l.props.stabilise,
    );
    expect(users.length).toBeGreaterThan(3);
    expect(pathsOf(now)).toEqual(pathsOf(doc));
    expect(shown(now, s.comp(), 9)).toBeDefined();
  });
});
