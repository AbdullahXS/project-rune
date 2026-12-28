import { commit, createComposition, createDocument, createLayer, type Layer } from "@rune/document";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  cuesAt,
  decodeSubtitles,
  frameAt,
  readSubtitles,
  SubtitleError,
  writeSubtitles,
} from "../src/index.ts";

const cue = (start: number, end: number, text = "x") => ({ start, end, text });

describe("subtitles in time", () => {
  it("shows what is spoken now, overlapping speakers together", () => {
    const cues = [cue(0, 2, "a"), cue(1, 5, "b"), cue(4, 6, "c"), cue(8, 9, "d")];
    const at = (t: number) => cuesAt(cues, t).map((c) => c.text);
    expect([at(0), at(1.5), at(2), at(4.5), at(7), at(8), at(9)]).toEqual([
      ["a"],
      ["a", "b"],
      ["b"],
      ["b", "c"],
      [],
      ["d"],
      [],
    ]);
  });

  it("are drawn as text from the start of their layer, unless they go into a file only", () => {
    const comp = createComposition({ duration: 10 });
    const layer = createLayer(comp, "captions", {
      start: 2,
      props: { cues: [cue(1, 3, "Hello\nthere")] },
    }) as Layer;
    const r = commit(
      createDocument({ name: "T" }),
      [
        { type: "composition.add", params: { composition: comp } },
        { type: "layer.add", params: { compositionId: comp.id, layers: [layer] } },
      ],
      { actor: "user" },
    );
    if (!r.ok) throw new Error(r.error.message);
    const at = (t: number, doc = r.doc) =>
      frameAt(doc, doc.compositions?.[comp.id] as typeof comp, t).layers[0]?.content;
    expect(at(2.5)).toBeUndefined();
    expect(at(3)).toMatchObject({ type: "text", text: "Hello\nthere", fromBottom: true });
    const off = commit(
      r.doc,
      [
        {
          type: "layer.set",
          params: { compositionId: comp.id, layerId: layer.id, path: "props.burn", value: false },
        },
      ],
      { actor: "user" },
    );
    expect(off.ok && at(3, off.doc)).toBeUndefined();
  });

  it("refuses subtitles out of order", () => {
    const comp = createComposition();
    const layer = createLayer(comp, "captions", { props: { cues: [cue(3, 4), cue(1, 2)] } });
    const r = commit(
      createDocument({ name: "T" }),
      [
        { type: "composition.add", params: { composition: comp } },
        { type: "layer.add", params: { compositionId: comp.id, layers: [layer] } },
      ],
      { actor: "user" },
    );
    expect(r.ok).toBe(false);
  });
});

describe("subtitle files", () => {
  it("reads SubRip, untidy as it comes", () => {
    const { cues, skipped } = readSubtitles(
      "\ufeff1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>First</i> line\r\n{\\an8}second\r\n\r\n" +
        "2\r\n00:00:05,000 --> 00:00:04,000\r\nbackwards\r\n\r\n" +
        "3\r\n0:00:03.25 --> 0:00:04.5\r\nno empty line\r\n4\r\n01:00:00,000 --> 01:00:01,000\r\nLate",
    );
    expect(skipped).toBe(1);
    expect(cues).toEqual([
      cue(1, 2.5, "First line\nsecond"),
      cue(3.25, 4.5, "no empty line"),
      cue(3600, 3601, "Late"),
    ]);
  });

  it("reads WebVTT with notes, styles, speakers and settings", () => {
    const { cues } = readSubtitles(
      "WEBVTT - Film\n\nSTYLE\n::cue { color: red }\n\nNOTE nothing --> here\n\nintro\n00:01.000 --> 00:02.000 align:start line:0%\n<v Ann>Fish &amp; chips &lt;3\n",
    );
    expect(cues).toEqual([cue(1, 2, "Fish & chips <3")]);
  });

  it("gives back what it wrote, in both formats", () => {
    const words = fc.stringMatching(/^[A-Za-z&<>é世 .,!?-]{1,40}$/).filter((s) => s.trim() === s);
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.nat(100000), fc.integer({ min: 1, max: 9000 }), words), {
          minLength: 1,
          maxLength: 20,
        }),
        (list) => {
          const cues = list
            .map(([s, d, text]) => cue(s / 1000, (s + d) / 1000, text))
            .sort((a, b) => a.start - b.start || a.end - b.end);
          // Without tags in the text a SubRip file cannot say "<b>" as words.
          const tidy = cues.filter((c) => !/[<>&]|-->/.test(c.text));
          if (tidy.length) expect(readSubtitles(writeSubtitles(tidy, "srt")).cues).toEqual(tidy);
          const web = cues.filter((c) => !c.text.includes("-->"));
          if (web.length) expect(readSubtitles(writeSubtitles(web, "vtt", "en")).cues).toEqual(web);
        },
      ),
    );
  });

  it("keeps an entry whole whatever is typed into it", () => {
    const cues = [cue(0, 1, "a\n\nb --> c"), cue(2, 3, "d")];
    const back = readSubtitles(writeSubtitles(cues, "srt")).cues;
    expect(back.map((c) => c.text)).toEqual(["a\nb -> c", "d"]);
  });

  it("bounds what a file can ask for", () => {
    expect(() => readSubtitles("not a subtitle file")).toThrow(SubtitleError);
    expect(() => decodeSubtitles(new Uint8Array(9 * 1024 * 1024))).toThrow(SubtitleError);
    const many = "00:01.000 --> 00:02.000\nx\n\n".repeat(20001);
    expect(() => readSubtitles(many)).toThrow(/more than/);
    const [long] = readSubtitles(`00:01.000 --> 00:02.000\n${"a".repeat(1e6)}`).cues;
    expect(long?.text.length).toBe(2000);
    // Endless brackets take no more time than plain text.
    readSubtitles(`00:01.000 --> 00:02.000\nx${"<{\\".repeat(500000)}`);
  });

  it("knows old code pages and UTF-16", () => {
    expect(decodeSubtitles(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe("café");
    expect(decodeSubtitles(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toContain("A");
  });
});
