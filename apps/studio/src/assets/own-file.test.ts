// @vitest-environment node
import { createDocument } from "@rune/document";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformAdapter } from "../platform/types.ts";
import { createWebPlatform } from "../platform/web.ts";
import { filesIn, ownThings, packOwn, readOwn } from "./own-file.ts";

let here: PlatformAdapter;
let there: PlatformAdapter;
let count = 0;
beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  here = createWebPlatform(`own-a-${++count}`);
  there = createWebPlatform(`own-b-${count}`);
});

async function fill() {
  const info = await here.blobs.put(new TextEncoder().encode("a picture"), "image/png");
  const file = { sha256: info.sha256, mime: "image/png" };
  await here.records.put("templates", "t1", { name: "Card", clip: "", storage: file });
  await here.records.put("own-brushes", "b1", { name: "Ink" });
  await here.records.put("my-assets", info.sha256, { sha256: info.sha256 });
  const now = new Date().toISOString();
  const { dna } = createDocument({ name: "x" });
  await here.kits.put({ id: "k1", name: "House", dna, createdAt: now, updatedAt: now });
  return info.sha256;
}

describe("one file with all own things", () => {
  it("carries templates, brushes and kits with their files to another device", async () => {
    const sha = await fill();
    const { file, missing } = await packOwn(await ownThings(here), here);
    expect(missing).toBe(0);
    const result = await readOwn(file, there);
    expect(result).toEqual({
      ok: true,
      added: 3,
      text: "Added 1 template, 1 brush, 1 brand kit",
    });
    expect((await there.records.list("templates"))[0]?.value).toMatchObject({ name: "Card" });
    expect((await there.blobs.get(sha))?.mime).toBe("image/png");
    expect((await there.kits.list()).map((k) => k.name)).toEqual(["House"]);
    // The assets of one's own are another thing, and far larger.
    expect(await there.records.list("my-assets")).toEqual([]);
  });

  it("adds nothing twice", async () => {
    await fill();
    const { file } = await packOwn(await ownThings(here), here);
    await readOwn(file, there);
    expect(await readOwn(file, there)).toMatchObject({ ok: true, added: 0 });
    expect(await there.records.list("own-brushes")).toHaveLength(1);
  });

  it("says when a file is something else", async () => {
    expect(await readOwn(new Blob(["no"]), there)).toMatchObject({ ok: false });
  });

  it("finds the files of a clipboard inside a template", () => {
    const sha = "a".repeat(64);
    const clip = `{"kind":"rune-nodes","assets":[{"storage":{"sha256":"${sha}","mime":"image/webp"}}]}`;
    expect([...filesIn({ clip })]).toEqual([[sha, "image/webp"]]);
  });
});
