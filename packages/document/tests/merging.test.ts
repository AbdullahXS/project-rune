import { describe, expect, it } from "vitest";
import {
  commit,
  createHistory,
  historyAfter,
  mergeDocuments,
  type Operation,
  type RuneDocument,
  type RuneNode,
  record,
  sameValue,
  textOf,
  undo,
  validateDocument,
} from "../src/index.ts";
import { mergeText } from "../src/merge-text.ts";
import { act, BOARD, design, idsFor, must, op, originOf, type Person, random } from "./people.ts";

const NAMES = ["ann", "bob", "cyd"];
const errors = (doc: RuneDocument) => {
  const r = validateDocument(doc);
  return r.ok ? [] : r.issues;
};
const words = (doc: RuneDocument, id: string) =>
  (textOf(doc.nodes[id] as RuneNode) ?? "").split(" ");

/** What a merge must not lose, looked up value by value. */
function losses(
  base: RuneDocument,
  sides: RuneDocument[],
  merged: RuneDocument,
  clashes: ReadonlySet<string | undefined>,
): string[] {
  const out: string[] = [];
  for (const [i, side] of sides.entries()) {
    const other = sides[1 - i] as RuneDocument;
    const copies = originOf(side);
    for (const [id, node] of Object.entries(side.nodes)) {
      const old = base.nodes[id];
      const now = merged.nodes[id];
      if (old === node || copies.has(id)) continue;
      if (!now) {
        if (!old || !sameValue({ ...old, children: 0 }, { ...node, children: 0 }))
          out.push(`${id} is gone`);
        continue;
      }
      if (clashes.has(id)) continue;
      for (const [key, value] of Object.entries(node.style.base)) {
        const at = (d: RuneDocument) => (d.nodes[id]?.style.base as Record<string, unknown>)?.[key];
        if (!sameValue(value, at(base)) && !sameValue(at(merged), value))
          out.push(`${id}.${key}: ${JSON.stringify([at(base), at(other), value, at(merged)])}`);
      }
      const kept = new Set(words(merged, id));
      const known = new Set(old ? words(base, id) : []);
      for (const w of words(side, id))
        if (w.startsWith("w") && !known.has(w) && !kept.has(w))
          out.push(
            `${id} lost ${w}: ${JSON.stringify([base, ...sides, merged].map((d) => d.nodes[id] && [textOf(d.nodes[id] as RuneNode), (d.nodes[id] as RuneNode).type]))}`,
          );
    }
  }
  return out;
}

function simulate(seed: number, apart: boolean) {
  const start = design(NAMES);
  let server = start;
  let revision = 0;
  const sum = { edits: 0, merges: 0, refused: [] as string[], lost: [] as string[], clashes: 0 };
  const r = random(seed);
  const people = NAMES.map((name) => {
    let count = 0;
    const p: Person & { base: RuneDocument; at: number } = {
      name,
      local: start,
      base: start,
      at: 0,
      nextId: () => `${name}t${String(count + 1).padStart(4, "0")}`,
      edit(ops: Operation[]) {
        const done = commit(p.local, ops, { actor: "user", ids: idsFor(p.nextId()) });
        if (!done.ok || done.patches.length === 0) return false;
        count++;
        sum.edits++;
        p.local = done.doc;
        return true;
      },
    };
    return p;
  });
  const sync = (p: (typeof people)[number]) => {
    if (p.at !== revision) {
      const ids = idsFor(`m${p.name}${revision}`);
      const merged = mergeDocuments(p.base, server, p.local, { ids });
      sum.merges++;
      if (!merged.ok) {
        // As in the app: this person has to choose. Here they take the version of the others.
        sum.refused.push(merged.message);
        p.local = server;
      } else {
        const clashes = new Set(merged.clashes.map((c) => c.nodeId));
        sum.clashes += clashes.size;
        sum.lost.push(...losses(p.base, [server, p.local], merged.doc, clashes));
        expect(errors(merged.doc)).toEqual([]);
        p.local = merged.doc;
      }
    }
    if (p.local !== server) {
      // Over the wire: nothing may depend on objects being shared.
      server = JSON.parse(JSON.stringify(p.local)) as RuneDocument;
      revision++;
    }
    p.base = server;
    p.local = server;
    p.at = revision;
  };
  const away = people.at(-1);
  for (let i = 0; i < 160; i++) {
    const p = people[Math.floor(r() * people.length)] as (typeof people)[number];
    act(p, r, apart);
    if ((p !== away || i < 16 || i >= 144) && r() < 0.35) sync(p);
  }
  for (let round = 0; round < 2; round++) for (const p of people) sync(p);
  for (const p of people) expect(p.local).toEqual(server);
  return sum;
}

describe("three people, one of them offline most of the time", () => {
  const SEEDS = [1, 2, 3, 5, 8, 13, 21, 34];
  it.each(SEEDS)("on different objects nothing is refused, lost or overwritten (%i)", (seed) => {
    const sum = simulate(seed, true);
    expect(sum.edits).toBeGreaterThan(100);
    expect(sum).toMatchObject({ refused: [], lost: [], clashes: 0 });
  });
  it.each(SEEDS)("on any object nothing is lost unsaid (%i)", (seed) => {
    const sum = simulate(seed, false);
    expect(sum.edits).toBeGreaterThan(100);
    expect(sum.lost).toEqual([]);
    // Only a rule that both broke together is left to the person.
    expect(sum.refused.filter((m) => !m.includes("is not allowed"))).toEqual([]);
  });
});

describe("two people", () => {
  const start = design(NAMES);
  const edit = (doc: RuneDocument, id: string, ...ops: Operation[]) => must(doc, ops, id);
  const style = (nodeId: string, set: object) =>
    op("node.updateStyle", { nodeId, target: "base", set });
  const merged = (theirs: RuneDocument, mine: RuneDocument) => {
    const r = mergeDocuments(start, theirs, mine, { ids: idsFor("merged") });
    if (!r.ok) throw new Error(r.message);
    expect(errors(r.doc)).toEqual([]);
    return r;
  };

  it("type in one text: both keep their words", () => {
    expect(mergeText("one two three", "zero one two three", "one two three four")).toBe(
      "zero one two three four",
    );
    expect(mergeText("one two three", "one three", "one two new three")).toBe("one new three");
    expect(mergeText("same", "same", "")).toBe("");
  });

  it("set the same value: mine stays and the clash is named", () => {
    const a = edit(
      start,
      "aaaa",
      style("n_annhead1", { left: 5 }),
      style("n_annhead1", { top: 7 }),
    );
    const b = edit(start, "bbbb", style("n_annhead1", { left: 9 }));
    const r = merged(a, b);
    expect(r.doc.nodes.n_annhead1?.style.base).toMatchObject({ left: 9, top: 7 });
    expect(r.clashes).toEqual([{ nodeId: "n_annhead1", name: expect.any(String), kind: "mine" }]);
  });

  it("one deletes what the other works on: it stays, with everything in it", () => {
    const gone = edit(start, "aaaa", op("node.delete", { nodeId: "n_annarea1" }));
    const worked = edit(start, "bbbb", style("n_anntext2", { opacity: 0.5 }));
    for (const r of [merged(gone, worked), merged(worked, gone)]) {
      expect(r.doc.nodes.n_annhead1).toBeDefined();
      expect(r.doc.nodes.n_anntext2?.style.base).toMatchObject({ opacity: 0.5 });
      expect(r.clashes.map((c) => c.kind)).toContain("kept");
    }
  });

  it("move two boxes into each other: no ring", () => {
    const into = (nodeId: string, parentId: string) =>
      op("node.move", { nodeId, parentId, index: 0 });
    const r = merged(
      edit(start, "aaaa", into("n_annarea1", "n_bobarea1")),
      edit(start, "bbbb", into("n_bobarea1", "n_annarea1")),
    );
    expect(r.doc.nodes.n_annarea1?.parentId).toBe("n_bobarea1");
    expect(r.doc.nodes.n_bobarea1?.parentId).toBe(BOARD);
  });

  it("add a page of the same name each", () => {
    const page = (id: string) => op("page.add", { pageId: id, name: "New", slug: "new" });
    const r = merged(
      edit(start, "aaaa", page("p_annpage")),
      edit(start, "bbbb", page("p_bobpage")),
    );
    expect(r.doc.pages.p_annpage?.slug).toBe("new");
    expect(r.doc.pages.p_bobpage?.slug).toBe("new-2");
  });

  it("one deletes a colour the other has begun to use: it is brought back", () => {
    const color = { group: "color", key: "extra", value: { value: "#123456" } };
    const base = edit(start, "cccc", op("token.upsert", color));
    const gone = edit(base, "aaaa", op("token.delete", { path: "color.extra" }));
    const used = edit(base, "bbbb", style("n_annhead1", { color: { token: "color.extra" } }));
    const r = mergeDocuments(base, gone, used);
    expect(r.ok && errors(r.doc)).toEqual([]);
    expect(r.ok && r.doc.dna.color.extra).toBeDefined();
  });

  it("break a rule only together: nothing is merged", () => {
    const rule = op("node.setRules", { nodeId: "n_annhead1", rules: { size: { max: 40 } } });
    const r = mergeDocuments(
      start,
      edit(start, "aaaa", rule),
      edit(start, "bbbb", style(BOARD, { fontSize: 60 })),
    );
    expect(r.ok).toBe(false);
  });

  it("a size follows both: the new place and the new width of the page", () => {
    const size = "p_size00";
    const r = merged(
      edit(
        start,
        "aaaa",
        op("page.update", { pageId: size, artboard: { width: 800, height: 800 } }),
      ),
      edit(start, "bbbb", style("n_annhead1", { left: 100 })),
    );
    const again = edit(
      edit(
        start,
        "aaaa",
        op("page.update", { pageId: size, artboard: { width: 800, height: 800 } }),
      ),
      "bbbb",
      style("n_annhead1", { left: 100 }),
    );
    const copy = start.pages[size]?.size?.links.n_annhead1 as string;
    expect(r.doc.nodes[copy]).toEqual(again.nodes[copy]);
  });

  it("undo goes on for what nobody else touched, and stops before what they did", () => {
    let doc = start;
    let history = createHistory();
    for (const [i, nodeId] of ["n_annhead1", "n_bobhead1", "n_anntext1"].entries()) {
      const r = commit(doc, [style(nodeId, { left: 50 + i })], { actor: "user" });
      if (!r.ok) throw new Error(r.error.message);
      doc = r.doc;
      const { patches, inversePatches } = r;
      history = record(history, {
        label: "",
        actor: "user",
        patches,
        inversePatches,
        at: i * 5000,
      });
    }
    const r = merged(edit(start, "aaaa", style("n_bobhead1", { left: 7 })), doc);
    const kept = historyAfter(history, doc, r.doc);
    // Theirs lost against mine there, so nothing of mine changed.
    expect(kept.past).toHaveLength(3);
    const other = merged(
      edit(start, "aaaa", op("node.rename", { nodeId: "n_bobhead1", name: "x" })),
      doc,
    );
    expect(historyAfter(history, doc, other.doc).past).toHaveLength(3);
    const moved = {
      ...doc,
      nodes: { ...doc.nodes, n_bobhead1: start.nodes.n_bobhead1 as RuneNode },
    };
    const cut = historyAfter(history, doc, moved);
    expect(cut.past).toHaveLength(1);
    expect(undo(cut, moved)?.doc.nodes.n_anntext1).toEqual(start.nodes.n_anntext1);
  });
});
