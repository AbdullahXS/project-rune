import { describe, expect, it } from "vitest";
import { guessDelimiter, looksLikeTable, parseTable, writeCsv } from "../src/table/csv.ts";

const rows = (text: string) => parseTable(text).rows;

describe("tables from text", () => {
  it("reads quotes, doubled quotes, line breaks in cells and any line ending", () => {
    expect(rows('Name,Note\r\n"Ada, L.","said ""hi""\r\nagain"\rBob,\n')).toEqual([
      ["Name", "Note"],
      ["Ada, L.", 'said "hi"\nagain'],
      ["Bob", ""],
    ]);
  });
  it("finds the separator, and obeys one that is named", () => {
    expect(guessDelimiter("a;b;c\n1,5;2;3")).toBe(";");
    expect(guessDelimiter("a\tb\n1,2\t3")).toBe("\t");
    expect(guessDelimiter("one\ntwo")).toBe(",");
    expect(rows("sep=;\na;b,c")).toEqual([["a", "b,c"]]);
  });
  it("keeps quotes inside a cell, evens out rows and drops empty ones at the end", () => {
    expect(rows('5" pipe,a\nb\n,\n')).toEqual([
      ['5" pipe', "a"],
      ["b", ""],
    ]);
    expect(rows("")).toEqual([]);
    expect(rows('"open')).toEqual([["open"]]);
  });
  it("drops the byte order mark and control characters", () => {
    expect(rows("\ufeffa\u0000,b\u0007")).toEqual([["a", "b"]]);
  });
  it("stays inside its limits and says so", () => {
    const t = parseTable("abcdef,2,3\n4,5,6\n7,8,9", { limits: { rows: 2, columns: 2, cell: 3 } });
    expect(t).toEqual({
      rows: [
        ["abc", "2"],
        ["4", "5"],
      ],
      delimiter: ",",
      cut: true,
    });
    expect(parseTable("a,b\n1,2").cut).toBe(false);
    expect(parseTable(`${"x".repeat(50)}`, { limits: { chars: 10 } }).cut).toBe(true);
  });
  it("knows cells from a spreadsheet", () => {
    expect(looksLikeTable("a\tb\n1\t2")).toBe(true);
    expect(looksLikeTable("a sentence, with commas")).toBe(false);
  });
  it("writes what it can read again", () => {
    const table = [
      ["a,b", 'c"d'],
      ["e\nf", " g "],
    ];
    expect(rows(writeCsv(table))).toEqual(table);
  });
});
