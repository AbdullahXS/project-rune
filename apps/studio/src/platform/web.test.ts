import { createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { createWebPlatform } from "./web.ts";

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
