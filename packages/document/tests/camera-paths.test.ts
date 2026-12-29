import { describe, expect, it } from "vitest";
import {
  type CameraMovement,
  cameraPathId,
  commit,
  copyLayers,
  createComposition,
  createHistory,
  createLayer,
  type Layer,
  type LayerOf,
  loadDocument,
  type Operation,
  packCameraPath,
  parseDocumentJson,
  type RuneDocument,
  record,
  redo,
  sequentialIds,
  undo,
  unpackCameraPath,
  validateDocument,
} from "../src/index.ts";
import { fixture, mustCommit } from "./helpers.ts";

const [WIDE, CLOSE] = ["a_wide00000001", "a_close0000001"];
const footage = (id: string, sha = "a", extra: object = {}) => ({
  id,
  kind: "video",
  name: id,
  origin: "upload",
  storage: {
    ...{ key: `local/${id}`, sha256: sha.repeat(64), mime: "video/mp4", bytes: 1000 },
    ...{ width: 1920, height: 1080, duration: 700, fps: 30, hasAudio: true },
  },
  ...extra,
});

/** A hand that shakes and wanders, as `cameraPath` writes it: hundredths of a pixel. */
function shake(count: number, from = 0, size = 1): CameraMovement {
  const list = (by: number, wide: number) =>
    Array.from({ length: count }, (_, i) => {
      const v = Math.sin(i * 0.31) * wide + Math.sin(i * 1.7 + size) * wide * 0.2 + i * wide * 0.01;
      return Math.round(v * size * by) / by;
    });
  return {
    ...{ from, step: 1 / 30, x: list(100, 14), y: list(100, 9) },
    ...{ angle: list(1e5, 0.004), scale: list(1e5, 0.002) },
  };
}
const settings = { strength: 1, smoothness: 1.5, zoom: 1.15 };

/** A film with clips of the wide camera; each goes by the path it is given. */
function film(paths: (CameraMovement | null)[]) {
  const { doc } = fixture();
  const ids = sequentialIds("clip");
  const composition = createComposition({ name: "Film", duration: 60, ids });
  const packed = paths.map((p) => p && packCameraPath(p));
  const layers = packed.map((path, i) =>
    createLayer(composition, "video", {
      ...{ ids, start: i, end: i + 1 },
      props: {
        assetId: WIDE,
        ...(path && { stabilise: { ...settings, path: cameraPathId(path) } }),
      } as never,
    }),
  );
  const cameraPaths = Object.fromEntries(
    packed.flatMap((path) => (path ? [[cameraPathId(path), path]] : [])),
  );
  const made = mustCommit(doc, [
    { type: "asset.add", params: { asset: footage(WIDE, "a", { cameraPaths }) } },
    { type: "asset.add", params: { asset: footage(CLOSE, "b") } },
    { type: "composition.add", params: { composition } },
    { type: "layer.add", params: { compositionId: composition.id, layers } },
  ] as Operation[]);
  return { doc: made, compositionId: composition.id, ids: layers.map((l) => l.id) };
}
const pathsOf = (doc: RuneDocument, id = WIDE) => {
  const asset = doc.assets[id];
  return asset?.kind === "video" ? asset.cameraPaths : undefined;
};
const clipOf = (doc: RuneDocument, comp: string, id: string) =>
  doc.compositions?.[comp]?.layers[id] as LayerOf<"video">;

describe("a camera path in the project", () => {
  it("gives back every number it was made from", () => {
    const path = shake(3000, 12.5);
    const packed = packCameraPath(path);
    const back = unpackCameraPath(packed);
    expect([back.from, back.step]).toEqual([path.from, path.step]);
    for (const k of ["x", "y", "angle", "scale"] as const) expect([...back[k]]).toEqual(path[k]);
    // Four numbers for each picture, in no more than a dozen letters.
    expect(JSON.stringify(packed).length).toBeLessThan(3000 * 12);
  });

  it("holds the largest numbers there may be", () => {
    const wild = [1e7, -1e7, 0, 1e7, 0.01];
    const path = { from: 0, step: 0.04, x: wild, y: wild, angle: wild, scale: wild };
    const packed = packCameraPath(path);
    const { doc } = film([path]);
    expect([...unpackCameraPath(packed).x]).toEqual(wild);
    expect([...unpackCameraPath(packed).angle]).toEqual(wild);
    expect(validateDocument(doc).ok).toBe(true);
  });

  it("is refused when it is damaged", () => {
    const { doc } = film([shake(20)]);
    const [id, path] = Object.entries(pathsOf(doc) ?? {})[0] ?? [];
    const withPath = (change: object) => {
      const copy = structuredClone(doc);
      Object.assign(pathsOf(copy)?.[id as string] as object, change);
      return validateDocument(copy).ok;
    };
    expect(withPath({})).toBe(true);
    // One list shorter than the others, a number that does not end, one far too long, no letters.
    expect(withPath({ x: path?.x.slice(0, -2) })).toBe(false);
    expect(withPath({ x: `${path?.x}g` })).toBe(false);
    expect(withPath({ x: `${"g".repeat(400)}A`.repeat(20) })).toBe(false);
    expect(withPath({ y: "" })).toBe(false);
    expect(withPath({ y: "A,B" })).toBe(false);
  });
});

describe("clips that go by one camera path", () => {
  const cut = (doc: RuneDocument, comp: string, id: string, to = comp): Operation => {
    const [second] = copyLayers([clipOf(doc, comp, id)], sequentialIds("half")) as [Layer];
    return { type: "layer.add", params: { compositionId: to, layers: [second] } };
  };

  it("share it when they are cut, copied or used in another composition", () => {
    const { doc, compositionId, ids } = film([shake(900)]);
    const before = JSON.stringify(doc).length;
    const other = createComposition({ name: "Other", ids: sequentialIds("other") });
    const next = mustCommit(doc, [
      cut(doc, compositionId, ids[0] as string),
      { type: "composition.add", params: { composition: other } },
      cut(doc, compositionId, ids[0] as string, other.id),
    ] as Operation[]);
    expect(pathsOf(next)).toEqual(pathsOf(doc));
    expect(JSON.stringify(next).length - before).toBeLessThan(3000);
  });

  it("let it go with the last of them, and undo brings both back", () => {
    const { doc, compositionId, ids } = film([shake(60), shake(60)]);
    let history = createHistory();
    let now = doc;
    const run = (ops: Operation[]) => {
      const r = commit(now, ops, { actor: "user" });
      if (!r.ok) throw new Error(r.error.message);
      now = r.doc;
      history = record(history, { label: "", at: 0, ...r, actor: "user" });
    };
    const remove = (id?: string) => ({
      type: "layer.remove",
      params: { compositionId, layerIds: [id] },
    });
    run([remove(ids[0])] as Operation[]);
    expect(pathsOf(now)).toEqual(pathsOf(doc));
    run([remove(ids[1])] as Operation[]);
    expect(pathsOf(now)).toBeUndefined();
    const back = undo(history, now);
    expect(pathsOf(back?.doc as RuneDocument)).toEqual(pathsOf(doc));
    const first = undo(back?.history as typeof history, back?.doc as RuneDocument);
    expect(first?.doc).toEqual(doc);
    const again = redo(first?.history as typeof history, first?.doc as RuneDocument);
    const twice = redo(again?.history as typeof history, again?.doc as RuneDocument);
    expect(twice?.doc).toEqual(now);
  });

  it("let it go when stabilising is taken off, or their composition is deleted", () => {
    const { doc, compositionId, ids } = film([shake(60)]);
    const target = { compositionId, layerId: ids[0] };
    const off = { type: "layer.set", params: { ...target, path: "props.stabilise" } } as Operation;
    expect(pathsOf(mustCommit(doc, [off]))).toBeUndefined();
    const gone = { type: "composition.remove", params: { compositionId } } as Operation;
    const next = mustCommit(doc, [gone]);
    expect(pathsOf(next)).toBeUndefined();
    const removed = mustCommit(next, [{ type: "asset.remove", params: { assetId: WIDE } }]);
    expect(removed.assets[WIDE]).toBeUndefined();
  });

  it("keep it while one step takes them out and puts them back, as making a multicam does", () => {
    const { doc, compositionId, ids } = film([shake(60)]);
    const clip = clipOf(doc, compositionId, ids[0] as string);
    const next = mustCommit(doc, [
      { type: "layer.remove", params: { compositionId, layerIds: ids } },
      { type: "layer.add", params: { compositionId, layers: [clip] } },
    ] as Operation[]);
    expect(pathsOf(next)).toEqual(pathsOf(doc));
  });

  it("keep the stretch each of them needs when one is measured again", () => {
    const { doc, compositionId, ids } = film([shake(60), shake(60)]);
    const [old] = Object.keys(pathsOf(doc) ?? {});
    const path = packCameraPath(shake(90, 7, 2));
    const id = cameraPathId(path);
    const measured = (layerId: string | undefined, from: RuneDocument): Operation[] => {
      const asset = from.assets[WIDE];
      const cameraPaths = { ...pathsOf(from), [id]: path };
      return [
        { type: "asset.replace", params: { asset: { ...asset, cameraPaths } } },
        {
          type: "layer.set",
          params: { compositionId, layerId, path: "props.stabilise.path", value: id },
        },
      ] as Operation[];
    };
    const one = mustCommit(doc, measured(ids[0], doc));
    expect(Object.keys(pathsOf(one) ?? {}).sort()).toEqual([old, id].sort());
    expect(clipOf(one, compositionId, ids[1] as string).props.stabilise?.path).toBe(old);
    const both = mustCommit(one, measured(ids[1], one));
    expect(Object.keys(pathsOf(both) ?? {})).toEqual([id]);
  });

  it("leave it with the old file when they show another", () => {
    const { doc, compositionId, ids } = film([shake(60)]);
    const swap = { type: "asset.swap", params: { assetId: WIDE, withId: CLOSE } } as Operation;
    const next = mustCommit(doc, [swap]);
    expect([pathsOf(next), pathsOf(next, CLOSE)]).toEqual([undefined, undefined]);
    expect(clipOf(next, compositionId, ids[0] as string).props.stabilise).toBeUndefined();
  });

  it("do not lose it when the file's entry is written again, only when the file is another", () => {
    const { doc } = film([shake(60)]);
    const credit = { author: "Ann" };
    // As a list on the screen may still hold it: from before the path was there.
    const stale = { type: "asset.replace", params: { asset: footage(WIDE, "a", { credit }) } };
    const next = mustCommit(doc, [stale] as Operation[]);
    expect(next.assets[WIDE]).toMatchObject({ credit });
    expect(pathsOf(next)).toEqual(pathsOf(doc));
    const other = { ...doc.assets[WIDE], storage: footage(WIDE, "c").storage };
    const changed = mustCommit(doc, [
      { type: "asset.replace", params: { asset: other } },
    ] as Operation[]);
    expect(pathsOf(changed)).toBeUndefined();
  });

  it("have it after an earlier version of the project is brought back, whichever that is", () => {
    const { doc, compositionId, ids } = film([shake(60)]);
    const target = { compositionId, layerId: ids[0] };
    const earlier = mustCommit(doc, [
      { type: "layer.set", params: { ...target, path: "props.stabilise" } },
    ] as Operation[]);
    for (const [now, then] of [
      [doc, earlier],
      [earlier, doc],
    ] as const) {
      const next = mustCommit(now, [
        { type: "version.restore", params: { document: structuredClone(then) } },
      ] as unknown as Operation[]);
      const { stabilise } = clipOf(next, compositionId, ids[0] as string).props;
      expect(pathsOf(next)).toEqual(stabilise && pathsOf(doc));
    }
  });
});

/** Release candidates of 0.4.0 kept the whole path in every clip. */
describe("a project with the camera path in its clips", () => {
  /** The same film as such a version wrote it. */
  function older(paths: (CameraMovement | null)[]) {
    const { doc, compositionId, ids } = film(paths);
    const raw = JSON.parse(JSON.stringify(doc)) as RuneDocument;
    delete (raw.assets[WIDE] as { cameraPaths?: unknown }).cameraPaths;
    for (const [i, id] of ids.entries()) {
      const { props } = clipOf(raw, compositionId, id);
      if (paths[i]) Object.assign(props, { stabilise: { ...settings, ...paths[i] } });
    }
    return { raw, doc, compositionId, ids };
  }

  it("opens as one that has it once, and nothing else is changed", () => {
    const [long, short] = [shake(900), shake(30, 5, 2)];
    const { raw, doc } = older([long, long, null, short, long]);
    const text = JSON.stringify(raw);
    const loaded = parseDocumentJson(text);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    expect(loaded.migratedFrom).toBeNull();
    expect(loaded.doc).toEqual(doc);
    expect(Object.keys(pathsOf(loaded.doc) ?? {})).toHaveLength(2);
    // What was handed over is not touched, and opening twice gives the same.
    expect(JSON.stringify(raw)).toBe(text);
    expect(loadDocument(raw)).toEqual(loaded);
    expect(loadDocument(loaded.doc)).toMatchObject({ ok: true, doc: loaded.doc });
  });

  it("is still told to be damaged when the path is", () => {
    const { raw, compositionId, ids } = older([shake(30)]);
    const { props } = clipOf(raw, compositionId, ids[0] as string);
    const old = props.stabilise as unknown as { x: number[]; y: unknown };
    old.x.pop();
    expect(loadDocument(raw)).toMatchObject({ ok: false, reason: "invalid" });
    old.y = "no list";
    expect(loadDocument(raw)).toMatchObject({ ok: false, reason: "invalid" });
  });
});
