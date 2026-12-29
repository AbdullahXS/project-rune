// @vitest-environment node
import "fake-indexeddb/auto";
import { commit, createDocument, type RuneDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { createWebPlatform } from "../platform/web.ts";
import { fitsOver } from "./leftover.ts";
import { createSaver } from "./saver.ts";

const addPage = (doc: RuneDocument, name: string) => {
  const params = { pageId: `p_${name.padEnd(8, "0")}`, name, slug: name };
  const r = commit(doc, [{ type: "page.add", params }], { actor: "user" });
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
};
const pages = (doc: unknown) => Object.values((doc as RuneDocument).pages).map((p) => p.name);

async function twoTabs() {
  const { projects } = createWebPlatform(`tabs-${Math.random()}`);
  const doc = createDocument({ name: "T" });
  await projects.put(doc);
  const open = async () => createSaver(projects, doc, await projects.getSummary(doc.id));
  return { projects, doc, a: await open(), b: await open() };
}

describe("one project open in two tabs", () => {
  it("each keeps what the other stored, over and over", async () => {
    const { projects, doc, a, b } = await twoTabs();
    const [one, two] = [addPage(doc, "one"), addPage(doc, "two")];
    expect(await a.save(one)).toBe(true);
    expect(a.behind()).toBe(false);
    expect(await b.save(two)).toBe(true);
    expect(pages(await projects.get(doc.id))).toEqual(expect.arrayContaining(["one", "two"]));
    // The second tab does not show the first page yet and goes on all the same.
    expect(b.behind()).toBe(true);
    const more = addPage(two, "three");
    expect(await b.save(more)).toBe(true);
    expect(await a.save(addPage(one, "four"))).toBe(true);
    const all = ["one", "two", "three", "four"];
    expect(pages(await projects.get(doc.id))).toEqual(expect.arrayContaining(all));
    // Then it comes in, and there is nothing left to bring.
    const shown = a.together(addPage(one, "four")) as RuneDocument;
    expect(pages(shown)).toEqual(expect.arrayContaining(all));
    expect(await a.keep(shown)).toBe(true);
    expect(a.behind()).toBe(false);
  });

  it("what the other tab deleted does not come back", async () => {
    const { projects, doc, a, b } = await twoTabs();
    const one = addPage(doc, "one");
    await a.save(one);
    await b.save(addPage(doc, "two"));
    const shown = b.together(addPage(doc, "two")) as RuneDocument;
    await b.keep(shown);
    await a.save(doc);
    expect(await b.save(addPage(shown, "three"))).toBe(true);
    const now = pages(await projects.get(doc.id));
    expect(now).toEqual(expect.arrayContaining(["two", "three"]));
    expect(now).not.toContain("one");
  });

  it("the cloud's version came in there: other work joins it, the same value does not go over it", async () => {
    const named = (d: RuneDocument, name: string) => ({ ...d, meta: { ...d.meta, name } });
    for (const [mine, fits] of [
      [(d: RuneDocument) => addPage(d, "two"), true],
      [(d: RuneDocument) => named(d, "Mine"), false],
    ] as const) {
      const { projects, doc, b } = await twoTabs();
      const cloud = {
        remoteId: "r1",
        baseRevision: 2,
        lastSyncedAt: "",
        dirtySinceSync: false,
        changeSeq: 0,
      };
      await projects.put(named(addPage(doc, "one"), "Theirs"), { cloud });
      expect(await b.save(mine(doc))).toBe(fits);
      const stored = (await projects.get(doc.id)) as RuneDocument;
      expect(stored.meta.name).toBe("Theirs");
      expect(pages(stored)).toContain("one");
      expect(pages(stored).includes("two")).toBe(fits);
    }
  });

  it("work put aside by a closed tab does not go over what the other stored", async () => {
    const { projects, doc, a, b } = await twoTabs();
    const left = (tab: typeof a) => ({ at: "9999", doc, ...tab.known() });
    const fits = async (tab: typeof a) => fitsOver(left(tab), await projects.getSummary(doc.id));
    expect([await fits(a), await fits(b)]).toEqual([true, true]);
    await new Promise((r) => setTimeout(r, 5));
    await a.save(addPage(doc, "one"));
    expect([await fits(a), await fits(b)]).toEqual([true, false]);
    await b.save(addPage(doc, "two"));
    // It stored both pages and shows one: what it shows is not the whole.
    expect([await fits(a), await fits(b)]).toEqual([false, false]);
  });
});
