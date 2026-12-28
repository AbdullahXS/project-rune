import { type DraftEntity, type Drafting, DraftingSchema, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  areaOf,
  blankDrafting,
  dist,
  extent,
  lengthOf,
  type P,
  pictureOf,
  plainMText,
  readDxf,
  writeDxf,
} from "../src/index.ts";

const ids = sequentialIds();
const newId = () => ids("e");
const bytes = (s: string) => new TextEncoder().encode(s);
const l = (layer: string) => ({ layer });
/** One of everything. */
export const sample = (): Drafting => {
  const list: DraftEntity[] = [
    {
      ...l("l_outline"),
      id: "e_plate0",
      type: "polyline",
      closed: true,
      points: [
        [0, 0],
        [400, 0],
        [400, 200, 0.41421356237309503],
        [350, 250],
        [0, 250],
      ],
    },
    { ...l("l_outline"), id: "e_hole00", type: "circle", c: [100.123456789, 120], r: 32.5 },
    { ...l("l_centre"), id: "e_axis00", type: "line", a: [50, 120], b: [150, 120] },
    { ...l("l_hidden"), id: "e_arc000", type: "arc", c: [250, 100], r: 60, from: 300, to: 45 },
    {
      ...l("l_hatch"),
      id: "e_hatch0",
      type: "hatch",
      of: ["e_plate0", "e_hole00"],
      pattern: "lines",
      spacing: 3,
      angle: 0,
    },
    {
      ...l("l_dims"),
      id: "e_width0",
      type: "dimension",
      kind: "linear",
      angle: 0,
      from: { e: "e_plate0", v: 0 },
      to: { e: "e_plate0", v: 1 },
      off: -40,
    },
    {
      ...l("l_dims"),
      id: "e_slant0",
      type: "dimension",
      kind: "aligned",
      from: { e: "e_plate0", v: 0 },
      to: { e: "e_hole00", at: "centre" },
      off: 30,
      text: "<> ±0,1",
    },
    {
      ...l("l_dims"),
      id: "e_angle0",
      type: "angle",
      corner: { e: "e_plate0", v: 0 },
      from: { e: "e_plate0", v: 1 },
      to: { e: "e_plate0", v: 4 },
      off: 60,
    },
    {
      ...l("l_dims"),
      id: "e_radius",
      type: "radius",
      of: { e: "e_hole00" },
      across: true,
      turn: 45,
      off: 80,
    },
    {
      ...l("l_dims"),
      id: "e_note00",
      type: "leader",
      to: { e: "e_arc000", at: "mid" },
      by: [40, 60],
      text: "Größe ⌀8 {H7}\nzwei",
    },
    {
      ...l("l_thin"),
      id: "e_text00",
      type: "text",
      at: [10, 300],
      text: "Küche 图 100%",
      height: 5,
      angle: 30,
      align: "centre",
    },
    { ...l("l_dims"), id: "e_area00", type: "reading", kind: "area", of: ["e_plate0"], by: [0, 0] },
  ];
  return {
    ...blankDrafting("mm"),
    scale: 5,
    entities: Object.fromEntries(list.map((e) => [e.id, e])),
  };
};
const read = (text: string, unit?: "mm" | "in") => {
  const r = readDxf(bytes(text), { newId, ...(unit && { unit }) });
  if (!r.ok) throw new Error(r.reason);
  // What comes out fits the document format.
  DraftingSchema.parse(r.drafting);
  return r;
};
const file = (entities: string, header = "9\n$INSUNITS\n70\n4\n", more = "") =>
  `0\nSECTION\n2\nHEADER\n${header}0\nENDSEC\n${more}0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`;
const only = <T extends DraftEntity["type"]>(d: Drafting, type: T) =>
  Object.values(d.entities).filter((e): e is Extract<DraftEntity, { type: T }> => e.type === type);

describe("there and back", () => {
  it.each(["mm", "cm", "m", "in", "ft"] as const)("keeps the geometry in %s", (unit) => {
    const d = { ...sample(), unit };
    const { drafting, report } = read(writeDxf(d).text);
    expect(report.guessed).toBe(false);
    const hole = only(drafting, "circle").find((c) => Math.abs(c.r - 32.5) < 1e-9);
    expect(dist(hole?.c as P, [100.123456789, 120])).toBeLessThan(1e-10);
    const plate = only(drafting, "polyline").find(
      (e) => e.closed && drafting.layers.find((x) => x.id === e.layer)?.name === "Outline",
    );
    expect(areaOf(plate as DraftEntity)).toBeCloseTo(
      areaOf(d.entities.e_plate0 as DraftEntity) as number,
      6,
    );
    const arc = only(drafting, "arc")[0];
    expect(arc?.from).toBeCloseTo(300, 9);
    expect(arc?.to).toBeCloseTo(45, 9);
  });
  it("keeps dimensions as dimensions, tied to the shapes again", () => {
    const { drafting: d } = read(writeDxf(sample()).text);
    const labels = [...only(d, "dimension"), ...only(d, "angle"), ...only(d, "radius")].map(
      (e) => pictureOf(d, e).label,
    );
    expect(labels.sort()).toEqual(["156.3 ±0,1", "400", "90°", "⌀65"].sort());
    expect(only(d, "dimension").find((e) => e.kind === "linear")?.from).toMatchObject({ v: 0 });
    expect(only(d, "radius")[0]?.turn).toBeCloseTo(45, 9);
  });
  it("keeps layers, line kinds, patterns and words", () => {
    const { drafting: d } = read(writeDxf(sample()).text);
    expect(d.layers.find((x) => x.name === "Centre lines")).toMatchObject({
      color: "#c02020",
      width: 0.25,
      line: "centre",
    });
    expect(d.layers.find((x) => x.name === "Hidden edges")?.line).toBe("dashed");
    expect(only(d, "hatch").find((h) => h.pattern !== "solid")).toMatchObject({
      pattern: "lines",
      spacing: expect.closeTo((3 * 5) / d.scale, 6),
    });
    const texts = only(d, "text").map((t) => t.text);
    expect(texts).toContain("Küche 图 100%");
    expect(texts).toContain("Größe ⌀8 {H7}\nzwei");
  });
  it("writes only plain characters, every pair on two lines", () => {
    const { text } = writeDxf(sample());
    expect(/^[\x20-\x7e\r\n]*$/.test(text)).toBe(true);
    const rows = text.trimEnd().split("\r\n");
    expect(rows.length % 2).toBe(0);
    rows.forEach((r, i) => {
      if (i % 2 === 0) expect(r).toMatch(/^\d+$/);
    });
    expect(text).not.toMatch(/NaN|Infinity|undefined/);
  });
});

describe("files of others", () => {
  it("asks about the unit when the file does not say it", () => {
    const line = "0\nLINE\n8\n0\n10\n0\n20\n0\n11\n10\n21\n0\n";
    expect(read(file(line, "")).report).toMatchObject({ guessed: true, unit: "mm" });
    expect(
      lengthOf(only(read(file(line, ""), "in").drafting, "line")[0] as DraftEntity),
    ).toBeCloseTo(254);
  });
  it("puts blocks in place: turned, mirrored, repeated and nested", () => {
    const blocks =
      "0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n2\nA\n10\n1\n20\n1\n0\nLINE\n8\n0\n10\n1\n20\n1\n11\n3\n21\n1\n0\nARC\n8\n0\n10\n1\n20\n1\n40\n1\n50\n0\n51\n90\n0\nENDBLK\n" +
      "0\nBLOCK\n2\nB\n10\n0\n20\n0\n0\nINSERT\n2\nA\n8\n0\n10\n5\n20\n0\n0\nENDBLK\n0\nENDSEC\n";
    const { drafting: d } = read(
      file(
        "0\nINSERT\n2\nB\n8\nWall\n10\n100\n20\n0\n41\n-1\n42\n1\n50\n90\n70\n2\n44\n50\n",
        undefined,
        blocks,
      ),
    );
    const lines = only(d, "line");
    expect(lines).toHaveLength(2);
    expect(d.layers.find((x) => x.id === lines[0]?.layer)?.name).toBe("Wall");
    // Mirrored in x, then a quarter turn: 5 to the right becomes 5 down.
    expect(dist(lines[0]?.a as P, [100, -5])).toBeLessThan(1e-9);
    expect(dist(lines[0]?.b as P, [100, -7])).toBeLessThan(1e-9);
    const arc = only(d, "arc")[0];
    expect([arc?.from, arc?.to]).toEqual([180, 270]);
  });
  it("turns ellipses and splines into few arcs, close to the curve", () => {
    const { drafting: d } = read(
      file(
        "0\nELLIPSE\n8\n0\n10\n0\n20\n0\n11\n100\n21\n0\n40\n0.4\n41\n0\n42\n6.283185307179586\n",
      ),
    );
    const [e] = only(d, "polyline");
    expect(e?.closed).toBe(true);
    // Half axes 100 and 40.
    expect(Math.abs((areaOf(e as DraftEntity) as number) / (Math.PI * 4000) - 1)).toBeLessThan(
      1e-5,
    );
    // Straight sides this close to it would be about 700.
    expect(e?.points.length).toBeLessThan(150);
    const spline =
      "0\nSPLINE\n8\n0\n70\n8\n71\n3\n72\n8\n73\n4\n40\n0\n40\n0\n40\n0\n40\n0\n40\n1\n40\n1\n40\n1\n40\n1\n10\n0\n20\n0\n10\n0\n20\n100\n10\n100\n20\n100\n10\n100\n20\n0\n";
    const [s] = only(read(file(spline)).drafting, "polyline");
    const middle = s?.points.reduce((best, p) =>
      Math.abs(p[0] - 50) < Math.abs(best[0] - 50) ? p : best,
    );
    expect(middle?.[1]).toBeCloseTo(75, 1);
  });
  it("mirrors what was drawn from behind and names what it leaves out", () => {
    const { drafting: d, report } = read(
      file(
        "0\nCIRCLE\n8\n0\n10\n-50\n20\n10\n40\n5\n210\n0\n220\n0\n230\n-1\n0\n3DSOLID\n8\n0\n0\nPOINT\n8\n0\n10\n1\n20\n1\n0\nCIRCLE\n8\n0\n67\n1\n10\n0\n20\n0\n40\n5\n",
      ),
    );
    expect(only(d, "circle")).toMatchObject([{ c: [50, 10] }]);
    expect(report.notes.join()).toMatch(/3dsolid.*|points|layout sheets/);
    expect(report.notes.join()).toContain("1 shapes on layout sheets");
    expect(report.dropped.join()).toContain("1 shapes on layout sheets");
    expect(report.changed).toEqual([]);
  });
  it("strips the formatting of long texts", () => {
    expect(
      plainMText("{\\fArial|b1;Raum} 1\\PFl\\U+00E4che: 12 m\\S2^;\\P\\H0.5x;a\\~b \\\\ \\{x\\}"),
    ).toBe("Raum 1\nFläche: 12 m2/\na b \\ {x}");
  });
});

describe("hostile files", () => {
  const line = "0\nLINE\n8\n0\n10\n0\n20\n0\n11\n10\n21\n0\n";
  it("stops at blocks that multiply without end", () => {
    let blocks = `0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n2\nB0\n${line}0\nENDBLK\n`;
    for (let i = 1; i < 12; i++) {
      blocks += `0\nBLOCK\n2\nB${i}\n${`0\nINSERT\n2\nB${i - 1}\n70\n1000\n71\n1000\n44\n1\n45\n1\n`.repeat(10)}0\nENDBLK\n`;
    }
    blocks += "0\nBLOCK\n2\nSELF\n0\nINSERT\n2\nSELF\n0\nINSERT\n2\nSELF\n0\nENDBLK\n0\nENDSEC\n";
    const { drafting, report } = read(
      file("0\nINSERT\n2\nB11\n0\nINSERT\n2\nSELF\n", undefined, blocks),
    );
    expect(Object.keys(drafting.entities).length).toBe(20_000);
    expect(report.notes[0]).toContain("Only the first");
    const self = readDxf(bytes(file("0\nINSERT\n2\nSELF\n", undefined, blocks)));
    expect(self.ok).toBe(false);
  });
  it("survives broken numbers, missing ends and noise", () => {
    const cases = [
      "",
      "0",
      "\u0000\u0001\u0002",
      file("0\nLINE\n10\nNaN\n20\n1e400\n11\n5\n21\n5\n"),
      file("0\nCIRCLE\n10\n1e300\n20\n0\n40\n1e300\n"),
      file("0\nCIRCLE\n10\n0\n20\n0\n40\n-5\n"),
      file("0\nLWPOLYLINE\n90\n999999999\n10\n0\n20\n0\n42\n1e99\n10\n1\n20\n1\n"),
      file("0\nSPLINE\n71\n9999999\n40\n0\n10\n0\n20\n0\n"),
      file("0\nSPLINE\n71\n3\n10\n0\n20\n0\n11\n0\n21\n0\n"),
      file("0\nHATCH\n91\n1000000\n92\n1\n93\n9999999\n72\n4\n94\n99\n95\n99999999\n96\n9999999\n"),
      file("0\nELLIPSE\n10\n0\n20\n0\n11\n0\n21\n0\n40\n0\n"),
      file("0\nINSERT\n2\n__proto__\n0\nTEXT\n1\nhi\n40\n-1\n"),
      file(line).slice(0, 90),
      `AutoCAD Binary DXF\r\n\u001a\u0000${file(line)}`,
    ];
    for (const text of cases) {
      const r = readDxf(bytes(text));
      if (r.ok) DraftingSchema.parse(r.drafting);
      else expect(r.reason).not.toBe("");
    }
    const good = file(line + "0\nCIRCLE\n8\n0\n10\n5\n20\n5\n40\n2\n");
    let seed = 9;
    for (let i = 0; i < 300; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      const k = seed % good.length;
      const r = readDxf(
        bytes(
          good.slice(0, k) + String.fromCharCode(33 + (seed % 90)) + good.slice(k + (seed % 5)),
        ),
      );
      if (r.ok) DraftingSchema.parse(r.drafting);
    }
  });
  it("refuses files that are too large before reading them", () => {
    expect(readDxf({ length: 49 * 1024 * 1024 } as Uint8Array)).toMatchObject({ ok: false });
  });
  it("chooses a scale that fits the sheet", () => {
    const { drafting: d } = read(file("0\nLINE\n8\n0\n10\n0\n20\n0\n11\n12000\n21\n8000\n"));
    expect(d.scale).toBe(50);
    expect(extent(d.entities)?.x1).toBe(12000);
  });
});
