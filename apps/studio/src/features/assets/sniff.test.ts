import { describe, expect, it } from "vitest";
import { looksLikeMedia, looksLikeSceneFile } from "./sniff.ts";

const head = (text: string) =>
  Uint8Array.from([...text.padEnd(16, "\0")].map((c) => c.charCodeAt(0)));

describe("routing a file by its bytes", () => {
  it("sends footage and sound to the media importer", () => {
    for (const start of [
      "\0\0\0 ftypisom",
      "\0\0\0 ftypqt  ",
      "\0\0\0 ftypM4A ",
      "\x1a\x45\xdf\xa3",
      "RIFF\0\0\0\0WAVE",
      "OggS",
      "fLaC",
      "ID3\x04",
      "\xff\xfb\x90",
      "\xff\xf1\x50",
    ]) {
      expect(looksLikeMedia(head(start)), JSON.stringify(start)).toBe(true);
    }
  });

  it("sends models and pictures of light to the 3D importer", () => {
    for (const start of ["glTF\x02", "#?RADIANCE\n", "#?RGBE\n", "v/1\x01"]) {
      expect(looksLikeSceneFile(head(start)), JSON.stringify(start)).toBe(true);
      expect(looksLikeMedia(head(start)), JSON.stringify(start)).toBe(false);
    }
    expect(looksLikeSceneFile(head("\x89PNG"))).toBe(false);
  });

  it("leaves pictures and documents to the picture importer", () => {
    for (const start of [
      "\x89PNG\r\n\x1a\n",
      "\xff\xd8\xff\xe0",
      "GIF89a",
      "RIFF\0\0\0\0WEBP",
      "\0\0\0 ftypavif",
      "\0\0\0 ftypheic",
      "<svg xmlns=",
    ]) {
      expect(looksLikeMedia(head(start)), JSON.stringify(start)).toBe(false);
    }
  });
});
