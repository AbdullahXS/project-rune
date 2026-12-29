import { describe, expect, it } from "vitest";
import type { ImportedFile, Part, VectorPart } from "../src/parts.ts";
import { CannotOpen, every } from "../src/parts.ts";
import { openSvg } from "../src/svg.ts";

const svg = (inner: string, head = 'viewBox="0 0 200 100" width="200" height="100"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${head}>${inner}</svg>`;
const of = <K extends Part["kind"]>(file: ImportedFile, kind: K) =>
  file.pages.flatMap((p) => every(p.parts)).filter((p) => p.kind === kind) as Extract<
    Part,
    { kind: K }
  >[];
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("openSvg", () => {
  it("leaves shapes alone as one drawing with the frame of the file", () => {
    const file = openSvg(
      svg(
        '<rect x="10" y="10" width="20" height="20" fill="#f00"/><circle cx="60" cy="50" r="9"/>',
      ),
    );
    const [part] = file.pages[0]?.parts ?? [];
    expect(file.pages[0]?.parts).toHaveLength(1);
    expect((part as VectorPart).asset.viewBox).toEqual([0, 0, 200, 100]);
    expect(part?.box).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(file.changes.kept).toContain("2 shapes");
  });

  it("keeps words as words, in place, between the drawings around them", () => {
    const file = openSvg(
      svg(
        '<rect width="200" height="100" fill="#eee"/><text x="20" y="40" font-size="16" font-family="Arial">Hello</text><circle cx="150" cy="50" r="9"/>',
      ),
    );
    expect(file.pages[0]?.parts.map((p) => p.kind)).toEqual(["vector", "text", "vector"]);
    const [text] = of(file, "text");
    expect(text).toMatchObject({ text: "Hello", size: 16, family: "Arial", baseline: 40 });
    expect(text?.box.x).toBeCloseTo(20);
  });

  it("puts letters placed one by one together to words", () => {
    // As drawing programs write kerned text.
    const file = openSvg(
      svg(
        '<text font-size="10"><tspan x="10 17.2 22.8 25 27.2" y="20">Hello</tspan><tspan x="36 45.4" y="20">We</tspan></text>',
      ),
    );
    expect(of(file, "text")[0]?.text).toBe("Hello We");
  });

  it("makes lines below each other one text", () => {
    const file = openSvg(
      svg(
        '<text font-size="10"><tspan x="10" y="20">One line</tspan><tspan x="10" y="32">Two lines</tspan></text>',
      ),
    );
    const texts = of(file, "text");
    expect(texts).toHaveLength(1);
    expect(texts[0]?.text).toBe("One line\nTwo lines");
    expect(texts[0]?.lineHeight).toBeCloseTo(1.2);
  });

  it("crops an embedded picture by the frame around it", () => {
    const file = openSvg(
      svg(
        `<clipPath id="c"><rect x="0" y="0" width="50" height="100"/></clipPath><g clip-path="url(#c)"><image width="100" height="100" preserveAspectRatio="none" xlink:href="${PNG}"/></g>`,
      ),
    );
    const [picture] = of(file, "picture");
    expect(picture?.box).toEqual({ x: 0, y: 0, width: 50, height: 100 });
    expect(picture?.crop).toMatchObject({ x: 0, width: 0.5, height: 1 });
    expect(file.pictures.size).toBe(1);
  });

  it("asks for nothing outside the file and says so", () => {
    const file = openSvg(
      svg(
        '<rect width="9" height="9"/><image href="https://example.org/a.png" width="9" height="9"/>',
      ),
    );
    expect(file.pictures.size).toBe(0);
    expect(file.changes.dropped.join()).toMatch(/linked|picture/i);
  });

  it("does not write out names that multiply themselves, in time or in memory", () => {
    // Written out, the last one is two thousand million letters.
    const names = "bcdefghij"
      .split("")
      .map((c, i) => `<!ENTITY ${c} "${`&${"abcdefghi"[i]};`.repeat(10)}">`)
      .join("");
    const laughs = `<!DOCTYPE svg [<!ENTITY a "ha">${names}]>${svg('<text x="1" y="20">&j;</text>')}`;
    const [heap, since] = [process.memoryUsage().heapUsed, performance.now()];
    const file = openSvg(laughs);
    expect(performance.now() - since).toBeLessThan(1000);
    expect(process.memoryUsage().heapUsed - heap).toBeLessThan(32 * 1024 * 1024);
    expect(of(file, "text").map((t) => t.text.length)).toEqual([3]);
  });

  it("says that links are gone, and keeps what they were on", () => {
    const file = openSvg(svg('<a href="https://example.org"><text x="1" y="9">Read on</text></a>'));
    expect(of(file, "text")[0]?.text).toBe("Read on");
    expect(file.changes.dropped).toContain("Links were left out");
  });

  it("refuses what is not a drawing", () => {
    expect(() => openSvg("<html></html>")).toThrow(CannotOpen);
    expect(() => openSvg(svg(""))).toThrow(CannotOpen);
  });

  it("makes a page larger than allowed smaller, with everything on it", () => {
    const file = openSvg(
      svg(
        '<text x="1000" y="1000" font-size="100">Hi</text><rect width="9" height="9"/>',
        'viewBox="0 0 20000 10000"',
      ),
    );
    expect(file.pages[0]).toMatchObject({ width: 10000, height: 5000 });
    expect(of(file, "text")[0]?.size).toBeCloseTo(50);
  });
});
