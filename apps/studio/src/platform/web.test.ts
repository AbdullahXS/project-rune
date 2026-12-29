import { createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { chooseFiles, createWebPlatform } from "./web.ts";

describe("web platform adapter", () => {
  it("put / list / get / remove", async () => {
    const p = createWebPlatform(`test-${Math.random()}`);
    const a = createDocument({ name: "A", kind: "website", ids: sequentialIds("a") });
    const b = createDocument({ name: "B", kind: "ui", ids: sequentialIds("b") });
    await p.projects.put(a);
    await new Promise((r) => setTimeout(r, 5));
    await p.projects.put(b);
    const list = await p.projects.list();
    expect(list.map((s) => s.name)).toEqual(["B", "A"]);
    expect(list[0]).toMatchObject({ id: b.id, kind: "ui", pageCount: 1 });
    expect(await p.projects.get(a.id)).toEqual(a);
    await p.projects.remove(a.id);
    expect(await p.projects.get(a.id)).toBeUndefined();
    expect((await p.projects.list()).map((s) => s.id)).toEqual([b.id]);
  });
});

describe("choosing files", () => {
  const field = () => document.querySelector("input[type=file]") as HTMLInputElement;

  it("keeps the field in the page until it is answered", async () => {
    const chosen = chooseFiles([".png", ".jpg"], true);
    expect(field().accept).toBe(".png,.jpg");
    expect(field().multiple).toBe(true);
    const file = new File(["x"], "a.png");
    Object.defineProperty(field(), "files", { value: [file] });
    field().dispatchEvent(new Event("change"));
    expect(await chosen).toEqual([file]);
    expect(field()).toBeNull();
  });

  it("gives nothing when the person changes their mind", async () => {
    const chosen = chooseFiles([".rune"]);
    field().dispatchEvent(new Event("cancel"));
    expect(await chosen).toEqual([]);
    expect(field()).toBeNull();
  });
});
