import type { Tag } from "@rune/print";
import { beforeEach, expect, it } from "vitest";
import { tagOf, tagsOf } from "./tags.ts";

beforeEach(() => {
  document.documentElement.lang = "en";
});

const read = (html: string) => {
  document.body.innerHTML = html;
  return tagsOf(document);
};
/** `H1(title)` with what is in it behind. */
const shape = (tags: Tag[]): unknown[] =>
  tags.map(({ role, id, alt, lang, scope, numbered, children }) => {
    const facts = [id, alt && `"${alt}"`, lang, scope, numbered && "numbered"].filter(Boolean);
    const name = `${role}(${facts.join(" ")})`;
    return children.length ? [name, ...shape(children)] : name;
  });

it("reads what the parts of a page mean, in the order they are read", () => {
  const tags = read(`
    <section data-rune-id="s">
      <h2 data-rune-id="h">Six  <strong data-rune-run="0">routes</strong></h2>
      <p data-rune-id="p" lang="de">Guten Tag</p>
      <img data-rune-id="i" alt="The harbour" src="">
      <img data-rune-id="line" alt="" src="">
      <span data-rune-id="cut"><span class="rp-v"><span class="rp-t"><img alt="A boat" src=""></span></span></span>
      <div data-rune-id="v" role="img" aria-label="Logo"><svg><text>x</text></svg></div>
      <div data-rune-id="box"><a data-rune-id="a" href="https://rune.example">More</a></div>
      <hr data-rune-id="rule" aria-hidden="true">
    </section>`);
  expect(shape(tags)).toEqual([
    [
      "Sect(s)",
      "H2(h)",
      "P(p de)",
      'Figure(i "The harbour")',
      'Figure(cut "A boat")',
      'Figure(v "Logo")',
      ["Div(box)", "Link(a)"],
    ],
  ]);
  expect(tags[0]!.children[0]!.title).toBe("Six routes");
});

it("tells the paragraphs and items of one text apart", () => {
  const tags = read(`
    <p data-rune-id="p"><span class="rl">One</span><span class="rl">Two</span></p>
    <ol data-rune-id="l"><li class="rli">First</li><li class="rli"><a href="#">Second</a></li></ol>`);
  expect(shape(tags)).toEqual([
    ["Div(p)", "P(p#0)", "P(p#1)"],
    ["L(l numbered)", ["LI()", "LBody(l#0)"], ["LI()", "LBody(l#1)"]],
  ]);
  expect(tagOf(document.querySelector("li a")!)).toBe("l#1");
});

it("tables and lists of frames keep their build, and parts of components their keys", () => {
  const tags = read(`
    <table data-rune-id="t"><thead data-rune-id="th"><tr data-rune-id="r"><th data-rune-id="c">Name</th></tr></thead>
      <tbody data-rune-id="tb"><tr data-rune-id="r2"><th data-rune-id="c2">Ada</th><td data-rune-id="c3">1815</td></tr></tbody></table>
    <ul data-rune-id="card"><li data-rune-part="n1"><p data-rune-part="n2">In a component</p></li></ul>`);
  expect(shape(tags)).toEqual([
    [
      "Table(t)",
      ["THead(th)", ["TR(r)", "TH(c Column)"]],
      ["TBody(tb)", ["TR(r2)", "TH(c2 Row)", "TD(c3)"]],
    ],
    ["L(card)", ["LI()", ["LBody(card/n1)", "P(card/n2)"]]],
  ]);
});
