import { afterEach, describe, expect, it, vi } from "vitest";
import { createEditorStore } from "../store/editor-store.ts";
import * as edits from "./edits.ts";
import { rectPath, removePoint, scaleTo, snapMove, splitSegment, turned } from "./geometry.ts";
import { isFree } from "./gesture.ts";
import { adapt, LEVELS, playTime, previewScale, startPace } from "./playback.ts";
import { layerProps, propAt } from "./properties.ts";
import { createSession } from "./session.ts";
import { resolveCompShortcut } from "./shortcuts.ts";
import { sample } from "./testing.ts";
import { fitPps, parseTimecode, timecode, toTime, toX, zoomAt } from "./timeline-math.ts";
import { buildRows, dropIndex } from "./timeline-rows.ts";

const POSITION = "transform.position";

function setup(names?: string[]) {
  const made = sample(names);
  const editor = createEditorStore({ doc: made.doc, save: async () => {}, mode: "advanced" });
  editor.getState().openComposition(made.compId);
  const session = createSession(editor, made.compId);
  const layer = (i: number) => session.comp().layers[made.ids[i] as string] as never;
  const position = (i: number) =>
    propAt(layer(i), POSITION)?.anim as { v: number[]; keys?: { t: number; v: number[] }[] };
  return { ...made, editor, session, layer, position };
}

describe("key editing", () => {
  it("animates, keys, moves and deletes on whole frames", () => {
    const s = setup();
    const ref = { layerId: s.ids[0] as string, path: POSITION };
    s.session.run(edits.toggleAnimation(s.session.comp(), ref, 0, [0, 0]), "a");
    s.session.run(edits.writeValue(s.session.comp(), ref, 1.01, [100, 0]), "b");
    expect(s.position(0).keys?.map((k) => k.t)).toEqual([0, 1]);

    const moved = edits.moveKeys(s.session.comp(), [{ ...ref, t: 1 }], 0.51);
    s.session.run(moved.ops, "c");
    expect(moved.keys[0]?.t).toBeCloseTo(1.5);
    expect(s.position(0).keys?.[1]?.t).toBeCloseTo(1.5);

    s.session.run(edits.deleteKeys(s.session.comp(), moved.keys), "d");
    expect(s.position(0).keys?.length).toBe(1);
  });

  it("pastes keys onto another layer relative to the playhead", () => {
    const s = setup();
    const ref = { layerId: s.ids[0] as string, path: POSITION };
    s.session.run(edits.toggleAnimation(s.session.comp(), ref, 0.5, [1, 2]), "a");
    s.session.run(edits.writeValue(s.session.comp(), ref, 1, [3, 4]), "b");
    const clip = edits.copyKeys(s.session.comp(), [
      { ...ref, t: 1 },
      { ...ref, t: 0.5 },
    ]);
    if (!clip) throw new Error("nothing copied");
    const pasted = edits.pasteKeys(s.session.comp(), clip, 2, [s.ids[1] as string]);
    s.session.run(pasted.ops, "p");
    expect(s.position(1).keys?.map((k) => [k.t, k.v])).toEqual([
      [2, [1, 2]],
      [2.5, [3, 4]],
    ]);
  });
});

describe("layer timing", () => {
  it("moves keys with the layer, past its old end, in one step", () => {
    const s = setup();
    const id = s.ids[0] as string;
    s.session.run(
      edits.toggleAnimation(s.session.comp(), { layerId: id, path: POSITION }, 0, [0, 0]),
      "a",
    );
    expect(s.session.run(edits.moveLayers(s.session.comp(), [id], 5), "m")).toBeNull();
    const layer = s.session.comp().layers[id];
    expect([layer?.start, layer?.end]).toEqual([5, 9]);
    expect(s.position(0).keys?.[0]?.t).toBe(5);
    s.editor.getState().undo();
    expect(s.session.comp().layers[id]?.start).toBe(0);
  });

  it("orders layers by the row they are dropped on", () => {
    const s = setup(["a", "b", "c"]);
    const [a] = s.ids as [string];
    expect(dropIndex(s.session.comp(), [a], 0)).toBe(2);
    expect(dropIndex(s.session.comp(), [a], 3)).toBe(0);
  });

  it("lists the top layer first and its properties when open", () => {
    const s = setup();
    const rows = buildRows(s.session.comp(), { [s.ids[1] as string]: "all" });
    expect(rows[0]?.kind).toBe("layer");
    expect(rows[0]?.id).toBe(s.ids[1]);
    expect(rows.filter((r) => r.kind === "prop").length).toBe(layerProps(s.layer(1)).length);
  });
});

describe("drags", () => {
  it("draws a draft, records one step on release and nothing when cancelled", () => {
    const s = setup();
    const id = s.ids[0] as string;
    const past = () => s.editor.getState().doc;
    const before = past();
    const drag = s.session.begin("Move");
    for (const x of [10, 20, 30]) {
      drag.update([edits.setOp(s.session.comp(), id, POSITION, { v: [x, 0] })]);
    }
    expect(past()).toBe(before);
    expect(s.session.view.getState().draft).not.toBeNull();
    drag.commit();
    expect(s.position(0).v).toEqual([30, 0]);
    expect(s.session.view.getState().draft).toBeNull();
    s.editor.getState().undo();
    expect(s.position(0).v).not.toEqual([30, 0]);

    const other = s.session.begin("Move");
    other.update([edits.setOp(s.session.comp(), id, POSITION, { v: [99, 0] })]);
    other.cancel();
    expect(s.position(0).v).not.toEqual([99, 0]);
  });
});

describe("open composition", () => {
  it("is dropped when undo removes it", () => {
    const made = sample();
    const editor = createEditorStore({ doc: made.doc, save: async () => {}, mode: "advanced" });
    const { compId } = made;
    editor.getState().openComposition(compId);
    editor
      .getState()
      .dispatch([{ type: "composition.remove", params: { compositionId: compId } }], {
        label: "Delete",
      });
    expect(editor.getState().compositionId).toBeNull();
  });
});

describe("timeline arithmetic", () => {
  it("converts between time, pixels and timecode", () => {
    expect(toTime(toX(1.25, 0.5, 100), 0.5, 100)).toBeCloseTo(1.25);
    expect(timecode(62.5, 30)).toBe("01:02:15");
    expect(parseTimecode("1:02:15", 30)).toBeCloseTo(62.5);
    expect(parseTimecode("2.5s", 30)).toBe(2.5);
    expect(parseTimecode("45", 30)).toBe(1.5);
    expect(parseTimecode("nope", 30)).toBeNull();
  });

  it("keeps the time under the pointer while zooming", () => {
    const limits = { width: 800, duration: 10, fps: 30 };
    const view = { left: 0, pps: fitPps(800, 10) };
    const next = zoomAt(view, 408, 4, limits);
    expect(toTime(408, next.left, next.pps)).toBeCloseTo(toTime(408, view.left, view.pps));
  });
});

describe("handles", () => {
  const identity: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const at = { position: [0, 0], anchor: [0, 0], scale: [0, 0], rotation: 0 } as never;

  it("scales up again from zero and through to mirrored", () => {
    expect(scaleTo(at, identity, [50, 50], [100, 25])).toEqual([2, 0.5]);
    expect(scaleTo(at, identity, [50, 50], [-50, 50])).toEqual([-1, 1]);
  });

  it("counts a turn across the half circle the short way", () => {
    expect(turned([0, 0], [-1, 0.01], [-1, -0.01])).toBeCloseTo(1.146, 2);
  });

  it("snaps a box's centre to a target's centre", () => {
    const snapped = snapMove(
      { x: 0, y: 0, width: 10, height: 10 },
      [43, 200],
      [{ x: 0, y: 0, width: 100, height: 100 }],
      5,
    );
    expect(snapped.delta[0]).toBe(45);
  });

  it("edits path points without leaving fewer than two", () => {
    const path = rectPath({ x: 0, y: 0, width: 10, height: 10 });
    expect(splitSegment(path, 0).points.length).toBe(5);
    let thin = path;
    for (let i = 0; i < 6; i++) thin = removePoint(thin, 0);
    expect(thin.points.length).toBe(2);
  });
});

describe("playback", () => {
  it("skips late frames, loops and stops", () => {
    expect(playTime(0, 0.52, [0, 2], false, 10).time).toBeCloseTo(0.5);
    expect(playTime(0, 2.3, [0, 2], true, 10).time).toBeCloseTo(0.3);
    expect(playTime(0, 3, [0, 2], false, 10)).toEqual({ time: 1.9, done: true });
  });

  it("gets coarser when frames are late and finer only after a calm stretch", () => {
    let pace = startPace(1);
    pace = adapt(pace, 400, 33);
    expect(pace.level).toBe(1); // one hiccup
    pace = adapt(pace, 80, 33);
    expect(pace.level).toBe(2);
    for (let i = 0; i < pace.patience - 1; i++) pace = adapt(pace, 20, 33);
    expect(pace.level).toBe(2);
    expect(adapt(pace, 20, 33).level).toBe(1);
  });

  it("never asks for a picture larger than the device can draw", () => {
    const level = LEVELS[0] as (typeof LEVELS)[number];
    const size = { width: 3840, height: 2160 };
    expect(previewScale("full", level, 2, size, 4096) * 3840).toBeLessThanOrEqual(4096);
    expect(previewScale("quarter", level, 1, size, 16384)).toBe(0.25);
  });
});

describe("shortcuts", () => {
  const key = (k: string, more: object = {}) =>
    resolveCompShortcut({
      key: k,
      code: "",
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      ...more,
    } as never);

  it("follows After Effects", () => {
    expect(key(" ")).toBe("play");
    expect(key("F9")).toBe("easyEase");
    expect(key("[", { code: "BracketLeft" })).toBe("moveStart");
    expect(key("“", { code: "BracketLeft", altKey: true })).toBe("trimStart");
    expect(key("d", { ctrlKey: true })).toBe("duplicate");
    expect(key("ArrowRight", { shiftKey: true })).toBe("nudge:10:0");
  });
});

describe("dragging without snapping", () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each([
    ["Win32", false],
    ["Linux x86_64", false],
    ["MacIntel", true],
    ["iPad", true],
  ])(
    "on %s: Control always, the system's own key only where it is Command",
    (platform, command) => {
      vi.stubGlobal("navigator", { platform });
      expect(isFree({ ctrlKey: false, metaKey: false })).toBe(false);
      expect(isFree({ ctrlKey: true, metaKey: false })).toBe(true);
      expect(isFree({ ctrlKey: false, metaKey: true })).toBe(command);
    },
  );
});
