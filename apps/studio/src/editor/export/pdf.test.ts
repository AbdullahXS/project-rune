import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { type PdfPage, writePdf } from "./pdf.ts";
import { densityFor } from "./pdf-page.ts";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const page = (over: Partial<PdfPage> = {}): PdfPage => ({
  width: 400,
  height: 200,
  image: { jpeg, width: 1200, height: 600 },
  words: [{ text: "Grüße)", x: 10, y: 20, width: 60, height: 24 }],
  links: [],
  ...over,
});
const latin = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

/** Follows the table of contents at the end of the file, as a reader does. */
function objects(bytes: Uint8Array): string[] {
  const text = latin(bytes);
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)?.[1]);
  const rows = text.slice(start).match(/\d{10} 00000 n /g)!;
  return rows.map((row, i) => {
    const at = Number.parseInt(row, 10);
    expect(text.slice(at)).toMatch(new RegExp(`^${i + 1} 0 obj\\n`));
    return text.slice(at, text.indexOf("\nendobj", at));
  });
}

describe("PDF", () => {
  it("is a valid file: every object is where the table says", () => {
    const all = objects(writePdf([page(), page()], "Menu"));
    expect(all).toHaveLength(7 + 2 * 3);
    expect(all.filter((o) => o.includes("/Type /Page ")).length).toBe(2);
    expect(all.find((o) => o.includes("/Type /Page "))).toContain("/MediaBox [0 0 300 150]");
  });

  it("keeps the words, in any script", () => {
    const words = ["Grüße)", "日本", "👋"].map((text, i) => ({
      ...page().words[0]!,
      text,
      y: i * 30,
    }));
    const bytes = writePdf([page({ words })], "x");
    const table = objects(bytes)
      .filter((o) => o.includes("/FlateDecode"))
      .map((o) => {
        const from = o.indexOf("stream\n") + 7;
        return latin(
          unzlibSync(Buffer.from(o.slice(from, o.lastIndexOf("\nendstream")), "latin1")),
        );
      });
    const map = new Map(
      [...table.join("\n").matchAll(/^<(\w{4})> <(\w+)>$/gm)].map((m) => [
        m[1]!,
        String.fromCharCode(...m[2]!.match(/.{4}/g)!.map((h) => Number.parseInt(h, 16))),
      ]),
    );
    const read = [...table.join("\n").matchAll(/<(\w+)> Tj/g)].map((m) =>
      m[1]!
        .match(/.{4}/g)!
        .map((id) => map.get(id))
        .join(""),
    );
    expect(read).toEqual(["Grüße) ", "日本 ", "👋 "]);
  });

  it("links to addresses and between pages, and nothing in a design can break out", () => {
    const box = { x: 0, y: 0, width: 40, height: 20 };
    const links = [
      { ...box, to: "https://example.com/a) >> /S /JavaScript" },
      { ...box, to: 1 },
    ];
    const text = latin(writePdf([page({ links }), page()], ") >> evil"));
    expect(text).not.toContain("JavaScript");
    expect(text).not.toContain("evil");
    expect(text).toContain("/Dest [11 0 R /Fit]");
    expect(text).toContain("/Rect [0 135 30 150]");
  });

  it("allows pages longer than a reader's limit, and lowers their density", () => {
    const text = latin(writePdf([page({ width: 1440, height: 38_400 })], "Long"));
    expect(text).toContain("/UserUnit 2");
    expect(text).toContain("14400]");
    expect(densityFor(800, 600)).toBe(3);
    expect(1440 * 9000 * densityFor(1440, 9000) ** 2).toBeCloseTo(36_000_000, -2);
  });
});
