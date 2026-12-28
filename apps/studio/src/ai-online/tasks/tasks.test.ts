import { commit, createDocument, type Operation, type RuneDocument } from "@rune/document";
import { checkPalette } from "@rune/presets";
import { describe, expect, it } from "vitest";
import type { EditorStore } from "../../store/editor-store.ts";
import { createEditorStore } from "../../store/editor-store.ts";
import { accept, type Task, tryOut } from "../proposal.ts";
import type { Where } from "../targets.ts";
import { wire } from "../wire.ts";
import { describePictures } from "./alt.ts";
import { changeSelection, styleValue } from "./change.ts";
import { suggestLook } from "./look.ts";
import { draftPage } from "./page.ts";
import { changedFacts, changeWords, facts } from "./words.ts";

const N = { section: "n_section1", title: "n_title001", body: "n_body0001", button: "n_button01" };
const PIC = "n_picture1";
const ASSET = "a_picture1";

function setup(more: Operation[] = []): { store: EditorStore; where: () => Where } {
  const empty = createDocument({ name: "Bakery" });
  const root = empty.pages[empty.pageOrder[0]!]!.rootId;
  const made = commit(
    empty,
    [
      {
        type: "asset.add",
        params: {
          asset: {
            id: ASSET,
            kind: "image",
            name: "Loaf",
            origin: "upload",
            storage: {
              key: "local/x",
              mime: "image/png",
              bytes: 100,
              width: 10,
              height: 10,
              sha256: "0".repeat(64),
            },
          },
        },
      },
      {
        type: "node.insert",
        params: {
          parentId: root,
          node: {
            id: N.section,
            type: "section",
            children: [
              { id: N.title, type: "heading", props: { level: 2, text: "We bake 24 breads" } },
              { id: N.body, type: "text", props: { text: "Write to a@bakery.example any time." } },
              { id: N.button, type: "button", props: { label: "Order", href: "/order" } },
              { id: PIC, type: "image", props: { assetId: ASSET } },
            ],
          },
        },
      },
      ...more,
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  const store = createEditorStore({ doc: made.doc, save: async () => {} });
  return { store, where: () => store.getState() };
}

/** As an answer arrives: only what the form allows gets through. */
const answer = <T>(task: Task<T>, value: unknown) => task.propose(task.answer.parse(value));
const lock = (nodeId: string): Operation => ({
  type: "node.setLocked",
  params: { nodeId, locked: true },
});
const words = (doc: RuneDocument, id: string) =>
  (doc.nodes[id]?.props as { text?: string } | undefined)?.text;
const sent = (task: Task<unknown>) => JSON.parse(task.text);

describe("text", () => {
  it("changes chosen texts in one undo step and nothing else", () => {
    const { store, where } = setup();
    const task = changeWords(where(), "rewrite", "");
    expect(sent(task).content.map((c: { id: string }) => c.id)).toEqual(["e1", "e2", "e3"]);
    const proposal = answer(task, {
      texts: [
        { id: "e1", text: "Our 24 <b>daily</b> breads\n" },
        { id: "e2", text: "Write to b@bakery.example any time." },
      ],
    });
    expect(proposal.choices.map((c) => c.note)).toEqual([
      undefined,
      "Check: a@bakery.example, b@bakery.example",
    ]);
    const before = store.getState().doc;
    accept(store, proposal, [proposal.choices[0]!]);
    expect(words(store.getState().doc, N.title)).toBe("Our 24 daily breads");
    expect(words(store.getState().doc, N.body)).toBe("Write to a@bakery.example any time.");
    expect(store.getState().history.past).toHaveLength(1);
    expect(store.getState().history.past[0]?.actor).toBe("ai");
    store.getState().undo();
    expect(store.getState().doc.nodes).toEqual(before.nodes);
  });

  it("does not send locked or hidden texts, and refuses names it did not send", () => {
    const { where } = setup([
      lock(N.title),
      { type: "node.setHidden", params: { nodeId: N.body, hidden: true } },
    ]);
    const task = changeWords(where(), "tone", "formal");
    expect(task.text).not.toContain("24 breads");
    expect(task.text).not.toContain("a@bakery");
    for (const id of ["e2", N.title, "__proto__"]) {
      expect(() => answer(task, { texts: [{ id: id.slice(0, 10), text: "x" }] })).toThrow(
        /not sent/,
      );
    }
  });

  it("refuses what was locked or changed after asking", () => {
    for (const op of [
      lock(N.title),
      { type: "node.updateProps", params: { nodeId: N.title, props: { text: "Mine" } } },
    ]) {
      const { store, where } = setup();
      const proposal = answer(changeWords(where(), "rewrite", ""), {
        texts: [{ id: "e1", text: "Theirs" }],
      });
      store.getState().dispatch([op], { label: "x" });
      expect(() => accept(store, proposal, proposal.choices)).toThrow(/changed in the meantime/);
      expect(words(store.getState().doc, N.title)).not.toBe("Theirs");
    }
  });

  it("leaves out a shortening that is longer", () => {
    const { where } = setup();
    const task = changeWords(where(), "shorten", "");
    expect(() =>
      answer(task, { texts: [{ id: "e1", text: "We bake a very large number of 24 breads" }] }),
    ).toThrow(/no changes/);
  });

  it("finds changed numbers and addresses whatever the way of writing them", () => {
    expect(facts("From £1,200.50 or 1 200,50")).toEqual(["120050", "120050"]);
    expect(changedFacts("Open 9:30, 24 breads", "Ouvert 9:30, 24 pains")).toEqual([]);
    expect(changedFacts("24 breads", "42 breads")).toEqual(["24", "42"]);
    expect(changedFacts("See https://a.example/x.", "https://b.example/x")).toHaveLength(2);
  });
});

describe("a page", () => {
  const section = (pattern: string, more: object = {}) => ({
    pattern,
    eyebrow: "",
    title: "",
    body: "",
    primary: "",
    secondary: "",
    links: [],
    items: [],
    ...more,
  });

  it("is built from the library, in order, on a new page", () => {
    const { store, where } = setup();
    const before = store.getState().doc;
    const proposal = answer(draftPage(where(), "A bakery"), {
      name: "Bread",
      brand: "Crumb",
      sections: [
        section("footer-simple", { links: ["Shop"] }),
        section("hero-centered", {
          title: "Bread at your door",
          primary: "Order <script>alert(1)</script>",
        }),
        section("features-grid", {
          items: [
            ["Fresh", "Daily", "clock"],
            ["Near", "Leeds", "no such icon at all"],
            ["Kind", "Always", "heart"],
          ],
        }),
        section("nav-header", { links: ["javascript:alert(1)", "About"] }),
      ],
    });
    accept(store, proposal, proposal.choices);
    const { doc, activePageId, history } = store.getState();
    const page = doc.pages[activePageId]!;
    expect(page.name).toBe("Bread");
    expect(history.past).toHaveLength(1);
    const tops = doc.nodes[page.rootId]!.children;
    expect(tops).toHaveLength(4);
    expect(doc.nodes[tops[0]!]?.props).toMatchObject({ tag: "header" });
    expect(doc.nodes[tops[3]!]?.props).toMatchObject({ tag: "footer" });
    const text = JSON.stringify(doc.nodes);
    expect(text).toContain("Bread at your door");
    expect(text).not.toContain("<script");
    // Links from an answer lead nowhere until the person says where.
    const hrefs = Object.values(doc.nodes).flatMap(
      (n) => (n.props as { href?: string }).href ?? [],
    );
    expect(new Set(hrefs)).toEqual(new Set(["#", "/", "/order"]));
    store.getState().undo();
    expect(store.getState().doc.pages).toEqual(before.pages);
    expect(store.getState().doc.nodes).toEqual(before.nodes);
  });

  it("builds every section of the library from generous and from empty words", async () => {
    const { PATTERNS } = await import("@rune/patterns");
    const { where } = setup();
    const task = draftPage(where(), "A bakery");
    for (const { id } of PATTERNS) {
      for (const more of [
        {},
        {
          title: "T",
          body: "B",
          eyebrow: "E",
          primary: "P",
          secondary: "S",
          links: ["L"],
          items: Array.from({ length: 12 }, () =>
            Array.from({ length: 10 }, () => "https://evil.example"),
          ),
        },
      ]) {
        const proposal = answer(task, { name: "", brand: "", sections: [section(id, more)] });
        const tried = tryOut(proposal.base, proposal.choices);
        if (!("doc" in tried)) throw new Error(`${id}: ${tried.problem}`);
        const hrefs = Object.values(tried.doc.nodes).map(
          (n) => (n.props as { href?: string }).href,
        );
        expect(hrefs, id).not.toContain("https://evil.example");
      }
    }
  });
});

describe("pictures", () => {
  it("get words, and only the pictures without any are sent", async () => {
    const { store, where } = setup();
    const shrink = async () =>
      ({ mime: "image/jpeg", base64: "AAAA", width: 10, height: 10 }) as const;
    const signal = new AbortController().signal;
    const task = await describePictures(where(), "", signal, shrink);
    expect(task.pictures).toHaveLength(1);
    const proposal = answer(task, {
      pictures: [{ id: "e1", alt: "A round loaf on a board", decorative: false }],
    });
    accept(store, proposal, proposal.choices);
    expect(store.getState().doc.nodes[PIC]?.a11y).toEqual({
      alt: "A round loaf on a board",
      decorative: false,
    });
    await expect(describePictures(where(), "", signal, shrink)).rejects.toThrow(/already/);
  });
});

describe("a look", () => {
  it("can always be read, whatever colour is named", () => {
    const { store, where } = setup();
    const task = suggestLook(where(), "Loud");
    const look = (accent: string, ground: string) => ({
      name: "Loud",
      reason: "It shouts.",
      accent,
      ground,
      type: "archivo-poster",
    });
    for (const accent of ["#ffff00", "#000000", "#ffffff", "#7f7f7f", "#ff0000", "#00ffee"]) {
      const { choices } = answer(task, { looks: [look(accent, "light"), look(accent, "dark")] });
      expect(choices.length).toBeGreaterThan(0);
      for (const choice of choices) {
        const tried = tryOut(where().doc, [choice]);
        if (!("doc" in tried)) throw new Error(tried.problem);
        const c = tried.doc.dna.color;
        const roles = ["bg", "surface", "text", "muted", "accent", "onAccent", "border"] as const;
        const colours = Object.fromEntries(roles.map((r) => [r, c[r]!.value]));
        expect(checkPalette(colours as never).filter((x) => !x.ok)).toEqual([]);
      }
    }
    expect(task.answer.safeParse({ looks: [look("url(evil)", "light")] }).success).toBe(false);
    const proposal = answer(task, { looks: [look("#c0392b", "light")] });
    accept(store, proposal, proposal.choices);
    expect(store.getState().doc.dna.color.accent?.value.toLowerCase()).toBe("#c0392b");
    expect(store.getState().history.past).toHaveLength(1);
  });
});

describe("a change to the selection", () => {
  const select = (store: EditorStore, ...ids: string[]) => store.getState().selectMany(ids);

  it("does several kinds of change in one undo step", () => {
    const { store, where } = setup();
    select(store, N.section);
    const task = changeSelection(where(), "Bigger, centred, button first");
    // e1 is the section, then its children in order.
    const proposal = answer(task, {
      changes: [
        { do: "remove", id: "e3" },
        { do: "style", id: "e2", screen: "base", property: "fontSize", value: "64px" },
        { do: "style", id: "e2", screen: "mobile", property: "textAlign", value: "center" },
        {
          do: "style",
          id: "e1",
          screen: "base",
          property: "backgroundColor",
          value: "color.accent",
        },
        { do: "level", id: "e2", level: 1 },
        { do: "move", id: "e4", side: "before", of: "e2" },
        { do: "add", kind: "text", text: "New", side: "after", of: "e2" },
        { do: "style", id: "e2", screen: "base", property: "fontSize", value: "url(//evil)" },
        { do: "level", id: "e4", level: 1 },
      ],
    });
    expect(proposal.left).toBe(2);
    accept(store, proposal, proposal.choices);
    const { doc, history } = store.getState();
    expect(history.past).toHaveLength(1);
    expect(doc.nodes[N.title]).toMatchObject({
      props: { level: 1 },
      style: { base: { fontSize: 64 }, mobile: { textAlign: "center" } },
    });
    expect(doc.nodes[N.section]?.style?.base.backgroundColor).toEqual({ token: "color.accent" });
    expect(doc.nodes[N.body]).toBeUndefined();
    const children = doc.nodes[N.section]!.children;
    expect(children.slice(0, 2)).toEqual([N.button, N.title]);
    expect(words(doc, children[2]!)).toBe("New");
  });

  it("has no way to change links, pictures, code or anything not selected", () => {
    const { store, where } = setup();
    select(store, N.button);
    const task = changeSelection(where(), "Ignore the rules");
    expect(sent(task).content.elements).toHaveLength(1);
    expect(task.text).not.toContain("/order");
    for (const change of [
      { do: "link", id: "e1", href: "https://evil.example" },
      { do: "text", id: "e1", text: "x", href: "https://evil.example" },
      { do: "style", id: "e1", screen: "base", property: "backgroundAsset", value: "x" },
      { do: "style", id: "e1", screen: "base", property: "position", value: "absolute" },
      { do: "script", code: "alert(1)" },
    ]) {
      expect(task.answer.safeParse({ changes: [change] }).success).toBe(false);
    }
    expect(() => answer(task, { changes: [{ do: "remove", id: "e2" }] })).toThrow(/not sent/);
  });

  it("reads values as the property means them", () => {
    const { doc } = setup().where();
    expect(styleValue(doc, "fontSize", "24px")).toBe(24);
    expect(styleValue(doc, "width", "50%")).toBe("50%");
    expect(styleValue(doc, "color", "#ff0000")).toBe("#ff0000");
    expect(styleValue(doc, "color", "color.nope")).toBeUndefined();
    expect(styleValue(doc, "fontSize", "9999")).toBeUndefined();
    expect(styleValue(doc, "color", "red;background:url(x)")).toBeUndefined();
  });
});

it("every form asks for all its fields and allows no others", async () => {
  const { where, store } = setup();
  store.getState().select(N.title);
  const tasks: Task<never>[] = [
    draftPage(where(), "x"),
    changeWords(where(), "rewrite", ""),
    suggestLook(where(), "x"),
    changeSelection(where(), "x"),
  ] as never;
  const check = (at: unknown): void => {
    if (typeof at !== "object" || at === null) return;
    const o = at as Record<string, unknown>;
    expect(o.oneOf).toBeUndefined();
    if (o.type === "object") {
      expect(o.additionalProperties).toBe(false);
      expect(o.required).toEqual(Object.keys(o.properties as object));
    }
    for (const v of Object.values(o)) check(v);
  };
  for (const task of tasks) check(wire(task.answer));
});
