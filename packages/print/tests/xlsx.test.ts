/** Excel files: what they show is read, and files made to do harm are refused in time. */
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { formatCell, XlsxFile } from "../src/index.ts";

const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function book(
  sheet: string,
  more: Record<string, string> = {},
  sheets = '<sheet name="Guests" sheetId="1" r:id="rId1"/>',
) {
  const files = {
    "xl/workbook.xml": `<?xml version="1.0"?><workbook ${MAIN} ${REL}><sheets>${sheets}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": `<worksheet ${MAIN}><sheetData>${sheet}</sheetData></worksheet>`,
    ...more,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}
const read = (bytes: Uint8Array, sheet = 0) => new XlsxFile(bytes).table(sheet);

describe("a sheet", () => {
  it("is read cell by cell, with empty rows and columns in their places", () => {
    const bytes = book(
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><r><t>Ta</t></r><r><t>ble</t></r></is></c></row>
       <row r="3"><c r="B3"><v>12.5</v></c><c r="C3" t="b"><v>1</v></c><c r="D3" t="str"><f>A1&amp;"x"</f><v>Name &lt;x&gt;</v></c></row>`,
      {
        "xl/sharedStrings.xml": `<sst ${MAIN}><si><r><t xml:space="preserve">Na</t></r><r><t>me</t></r><rPh sb="0" eb="1"><t>spoken</t></rPh></si></sst>`,
      },
    );
    expect(read(bytes)).toEqual({
      rows: [
        ["Name", "", "Table", ""],
        ["", "", "", ""],
        ["", "12.5", "TRUE", "Name <x>"],
      ],
      cut: false,
    });
  });

  it("can be chosen by name, and hidden ones are marked", () => {
    const bytes = book(
      "",
      {
        "xl/worksheets/sheet2.xml": `<x:worksheet xmlns:x="m"><x:sheetData><x:row><x:c><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
      },
      '<sheet name="A &amp; B" r:id="rId1"/><sheet name="Old" state="hidden" r:id="rId2"/>',
    );
    const file = new XlsxFile(bytes);
    expect(file.sheets).toEqual([
      { name: "A & B", hidden: false },
      { name: "Old", hidden: true },
    ]);
    expect(file.table(1).rows).toEqual([["7"]]);
  });

  it("shows dates and amounts as Excel does", () => {
    const bytes = book('<row><c s="1"><v>46015</v></c><c s="2"><v>1234.5</v></c></row>', {
      "xl/styles.xml": `<styleSheet ${MAIN}><numFmts><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00&quot; EUR&quot;"/></numFmts><cellStyleXfs><xf numFmtId="9"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`,
    });
    expect(read(bytes).rows).toEqual([["24.12.2025", "1,234.50 EUR"]]);
  });
});

it("writes numbers by their format", () => {
  const cases: [number, string, string][] = [
    [0.1 + 0.2, "", "0.3"],
    [1234567.891, "#,##0.00", "1,234,567.89"],
    [0.256, "0.0%", "25.6%"],
    [-5, "0.00;[Red](0.00)", "(5.00)"],
    [0, '0;-0;"none"', "none"],
    [-2.5, "0.0", "-2.5"],
    [7, "000", "007"],
    [12.5, "[$€-407] #,##0.00", "€ 12.50"],
    [1500000, '0.0,,"M"', "1.5M"],
    [0.75, "h:mm AM/PM", "6:00 PM"],
    [1.5, "[h]:mm", "36:00"],
    [46015, "dddd, mmmm d, yyyy", "Wednesday, December 24, 2025"],
    [1, "#14", "1900-01-01"],
    [1e20, "", "1E+20"],
    [3, "0.##", "3"],
  ];
  for (const [value, code, shown] of cases)
    expect([code, formatCell(value, code)]).toEqual([code, shown]);
});

describe("a file made to do harm", () => {
  it("cannot swell beyond its limit, whatever it says about its size", () => {
    const bytes = book('<row><c t="s"><v>0</v></c></row>', {
      "xl/sharedStrings.xml": " ".repeat(30_000_000),
    });
    expect(bytes.length).toBeLessThan(100_000);
    const file = new XlsxFile(bytes, { unpacked: 1_000_000 });
    const started = performance.now();
    expect(() => file.table(0)).toThrow(/unpacks/);
    // It stops at the limit. What takes long on a busy machine is packing the file above.
    expect(performance.now() - started).toBeLessThan(2_000);
  }, 30_000);

  it("cannot define entities or ask for other files", () => {
    const bomb = '<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b SYSTEM "file:///etc/passwd">]><sst/>';
    const bytes = book('<row><c t="s"><v>0</v></c></row>', { "xl/sharedStrings.xml": bomb });
    expect(() => read(bytes)).toThrow(/definitions/);
    // An unknown entity stays the text it is.
    expect(read(book('<row><c t="str"><v>&b;</v></c></row>')).rows).toEqual([["&b;"]]);
    const outside = book("", {
      "xl/_rels/workbook.xml.rels":
        '<Relationships><Relationship Id="rId1" TargetMode="External" Target="https://evil.example/worksheets/a.xml"/></Relationships>',
    });
    expect(() => new XlsxFile(outside)).toThrow(/no table/);
  });

  it("cannot fill the memory with far cells, rows and long texts", () => {
    const far = read(
      book(
        `<row r="1"><c r="A1"><v>1</v></c><c r="XFD1"><v>2</v></c></row><row r="1048576"><c r="A1048576"><v>3</v></c></row>`,
      ),
    );
    expect(far.rows).toEqual([["1"]]);
    expect(far.cut).toBe(true);
    const long = read(book(`<row><c t="str"><v>${"x".repeat(50_000)}</v></c></row>`));
    expect(long.rows[0]![0]).toHaveLength(2000);
    expect(long.cut).toBe(true);
  });

  it("is refused in plain words when it is broken, old or something else", () => {
    const good = book('<row><c r="A1"><v>1</v></c></row>');
    expect(() => new XlsxFile(strToU8("Name;Town"))).toThrow("This is not an Excel file.");
    expect(() => new XlsxFile(good.subarray(0, 200))).toThrow(/damaged/);
    expect(() => new XlsxFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).toThrow(/password/);
    expect(() => new XlsxFile(zipSync({ "word/document.xml": strToU8("<x/>") }))).toThrow(
      "This is not an Excel file.",
    );
    // Any single wrong byte leads to a table or to an error, never to a hang or a crash.
    for (let i = 0; i < good.length; i += 3) {
      const broken = good.slice();
      broken[i] = broken[i]! ^ 0xff;
      try {
        expect(Array.isArray(read(broken).rows)).toBe(true);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
      }
    }
  });
});
