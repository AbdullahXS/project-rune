// @vitest-environment node
/** A film that is dropped on a page becomes a picture that plays it. */
import { createDocument } from "@rune/document";
import { beforeEach, expect, it, vi } from "vitest";
import { createEditorStore } from "../store/editor-store.ts";
import { insertImageFiles } from "./insert.ts";

const importFilm = vi.hoisted(() => vi.fn());
vi.mock("../features/assets/film-still.ts", () => ({ importFilm }));

const storage = (mime: string, n: string) => ({
  ...{ key: `local/${n.repeat(64)}`, sha256: n.repeat(64), mime, bytes: 9 },
  ...{ width: 1920, height: 1080 },
});
const still = {
  ...{ id: "a_still0000001", kind: "image", name: "Tour", origin: "upload" },
  storage: storage("image/jpeg", "a"),
};
const film = {
  ...{ id: "a_tour00000001", kind: "video", name: "Tour", origin: "upload" },
  storage: { ...storage("video/mp4", "b"), duration: 4, fps: 25, hasAudio: false },
};
const MP4 = new File(["\0\0\0\x18ftypisom\0\0\0\0isom"], "Tour.mp4");
const place = { containerId: null, at: { x: 0, y: 0 } };

const open = () =>
  createEditorStore({ doc: createDocument({ name: "Site" }), save: async () => {} });

beforeEach(() => importFilm.mockReset());

it("places its picture with the film, in one step", async () => {
  importFilm.mockResolvedValue({ ok: true, asset: still, film });
  const store = open();
  const before = store.getState().doc;
  expect(await insertImageFiles(store, [MP4], place)).toEqual([]);
  const { doc, selected } = store.getState();
  expect(Object.keys(doc.assets).sort()).toEqual([still.id, film.id]);
  const [id] = [...selected];
  expect(doc.nodes[id!]).toMatchObject({
    type: "image",
    name: "Tour",
    props: { assetId: still.id, film: { assetId: film.id, autoplay: true, loop: true } },
  });
  store.getState().undo();
  expect(store.getState().doc.nodes).toEqual(before.nodes);
  expect(store.getState().doc.assets).toEqual({});
});

it("says why a film cannot be placed", async () => {
  importFilm.mockResolvedValue({ ok: false, message: "Tour.mp4: cannot be played." });
  const store = open();
  expect(await insertImageFiles(store, [MP4], place)).toEqual(["Tour.mp4: cannot be played."]);
  expect(store.getState().doc.assets).toEqual({});
});
