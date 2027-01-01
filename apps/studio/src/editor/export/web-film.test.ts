// @vitest-environment node
import type { RuneDocument } from "@rune/document";
import { beforeEach, expect, it, vi } from "vitest";
import { MAX_WEB_FILM, webFilm } from "./web-film.ts";

const stored = vi.hoisted(() => ({ file: null as Blob | null }));
vi.mock("../../platform/index.ts", () => ({
  getPlatform: () => ({ blobs: { getFile: async () => stored.file ?? undefined } }),
}));

const box = (kind: string, inside: string) =>
  `\0\0\0${String.fromCharCode(inside.length + 8)}${kind}${inside}`;
const FILM = box("ftyp", "isom") + box("moov", box("udta", "+48.8584")) + box("mdat", "pictures");
const blobOf = (text: string) => new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))]);

const design = (film: boolean) =>
  ({
    nodes: {
      n1: { type: "image", props: { assetId: null, ...(film && { film: { assetId: "a" } }) } },
    },
  }) as unknown as RuneDocument;
const asset = (mime: string, bytes = 100) =>
  ({ id: "a", kind: "video", name: "Tour", storage: { mime, bytes, sha256: "x" } }) as never;

let warnings: string[];
beforeEach(() => {
  warnings = [];
  stored.file = blobOf(FILM);
});

it("takes a film that a page plays, without the place it was filmed", async () => {
  const made = await webFilm(design(true), asset("video/mp4"), warnings);
  const text = String.fromCharCode(...made!);
  expect(text).toContain("pictures");
  expect(text).not.toContain("48.8584");
  expect(warnings).toEqual([]);
});

it("leaves footage alone that no page plays", async () => {
  expect(await webFilm(design(false), asset("video/mp4"), warnings)).toBeNull();
  expect(warnings).toEqual([]);
});

it.each([
  ["video/quicktime", 100, FILM, "browsers cannot play"],
  ["video/mp4", MAX_WEB_FILM + 1, FILM, "too large"],
  ["video/mp4", 100, "broken", "cannot be read"],
  ["video/mp4", 100, null, "not stored on this device"],
])("says why %s of %i bytes stays a still", async (mime, bytes, text, why) => {
  stored.file = text === null ? null : blobOf(text);
  expect(await webFilm(design(true), asset(mime, bytes), warnings)).toBeNull();
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain("Tour");
  expect(warnings[0]).toContain(why);
});
