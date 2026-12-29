// @vitest-environment node
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { familyFor, namesIn } from "./fonts.ts";
import { designKind, unpacked } from "./kind.ts";

const file = (name: string, ...parts: BlobPart[]) => new File(parts, name);

describe("what a file is", () => {
  it("goes by its bytes, whatever it is called", async () => {
    expect(await designKind(file("a.txt", "8BPS\0\u0001"))).toBe("psd");
    expect(await designKind(file("logo.ai", "%PDF-1.6 …"))).toBe("pdf");
    expect(await designKind(file("x", '<?xml version="1.0"?>\n<svg width="1">'))).toBe("svg");
    const wide = Buffer.from("\ufeff<svg xmlns=''/>", "utf16le");
    expect(await designKind(file("x", wide))).toBe("svg");
    expect(await designKind(file("photo.png", "\x89PNG"))).toBeNull();
  });
  it("says why one of the right name cannot be read", async () => {
    expect(await designKind(file("old.ai", "%!PS-Adobe-3.0"))).toMatchObject({
      reason: expect.stringContaining("Create PDF Compatible File"),
    });
    expect(await designKind(file("a.pdf", "hello"))).toMatchObject({
      reason: "It is not a PDF inside.",
    });
  });
  it("unpacks an svgz, but not without end", async () => {
    const small = await unpacked(new Blob([gzipSync("<svg/>")]));
    expect(await small.text()).toBe("<svg/>");
    const bomb = new Blob([gzipSync(Buffer.alloc(60 * 1024 * 1024))]);
    await expect(unpacked(bomb)).rejects.toThrow(RangeError);
  });
});

describe("fonts for those of the file", () => {
  const nothing = () => false;
  const family = (name: string, installed: (f: string) => boolean = nothing, hint = {}) => {
    const found = familyFor({ family: name, hint }, installed);
    return [found.family.family, found.family.source, found.exact];
  };
  it("takes the same one, however it is written", () => {
    expect(namesIn("'Open Sans', Arial, sans-serif")).toEqual(["Open Sans", "Arial"]);
    expect(family("'Open Sans', sans-serif")).toEqual(["Open Sans", "google", true]);
    expect(family("PlayfairDisplay-Bold")).toEqual(["Playfair Display", "google", true]);
  });
  it("prefers what is on the device to a substitute", () => {
    expect(family("Aptos", (f) => f === "Aptos")).toEqual(["Aptos", "system", true]);
    expect(family("Arial", (f) => f === "Arial")).toEqual(["Arial", "system", true]);
  });
  it("takes one of the same widths or kind otherwise", () => {
    expect(family("Helvetica-Bold")).toEqual(["Arimo", "google", false]);
    expect(family("Unheard Of", nothing, { serif: true })).toEqual(["Tinos", "google", false]);
    expect(family("Unheard Mono")).toEqual(["Courier Prime", "google", false]);
    // Only the kind was asked for, so nothing was replaced.
    expect(family("serif")).toEqual(["Tinos", "google", true]);
  });
});
