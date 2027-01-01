import { createDocument } from "@rune/document";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectFile } from "../../platform/types.ts";
import { createWebPlatform } from "../../platform/web.ts";
import { AGAIN_MS, createFileKeeper, QUIET_MS } from "./project-file.ts";

vi.mock("../../engine/errors.ts", () => ({ reportError: vi.fn() }));

let n = 0;
/** A device with one project and a pretend disk for its file. */
async function device() {
  const doc = createDocument({ name: "Coffee shop" });
  const files: Record<string, ProjectFile> = {};
  const written: { id: string; version: string; over: boolean }[] = [];
  const disk = { answer: "Coffee-shop.rune" as string | null, fails: "", missing: 0 };
  const platform = {
    ...createWebPlatform(`project-file-${++n}`),
    projectFiles: {
      list: async () => structuredClone(files),
      async choose(id: string, name: string) {
        expect(name).toBe("Coffee-shop.rune");
        if (disk.answer) files[id] = { name, folder: "D:\\Work", now: "ready", version: null };
        return disk.answer;
      },
      async write(id: string, _file: Blob, version: string, over = false) {
        if (disk.fails) throw new Error(disk.fails);
        const file = files[id]!;
        if (file.now === "changed" && !over) throw new Error("changed");
        files[id] = { ...file, now: "ready", version };
        written.push({ id, version, over });
      },
      async forget(id: string) {
        delete files[id];
      },
    },
  };
  await platform.projects.put(doc);
  const keeper = createFileKeeper(
    () => platform,
    async () => ({ file: new Blob(["x"]), missing: disk.missing }),
  );
  return { doc, platform, files, written, disk, keeper };
}

describe("a project in a file of one's choice", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T10:00:00Z") }));
  afterEach(() => vi.useRealTimers());

  it("is written when the file is chosen, and again once a change has settled", async () => {
    const { doc, platform, written, disk, keeper } = await device();
    disk.answer = null;
    expect(await keeper.choose(doc.id)).toBe(false);
    disk.answer = "Coffee-shop.rune";
    expect(await keeper.choose(doc.id)).toBe(true);
    expect(written).toHaveLength(1);
    expect(keeper.store.getState().files[doc.id]?.version).toBe(written[0]?.version);

    await keeper.catchUp(true);
    expect(written).toHaveLength(1);
    vi.setSystemTime(Date.now() + 60_000);
    await platform.projects.put(doc);
    await keeper.catchUp(true);
    expect(written, "while somebody is working on it").toHaveLength(1);
    vi.setSystemTime(Date.now() + QUIET_MS);
    await keeper.catchUp(true);
    await keeper.catchUp(true);
    expect(written).toHaveLength(2);
  });

  it("never replaces what somebody else wrote, until the person says so", async () => {
    const { doc, platform, files, written, keeper } = await device();
    await keeper.choose(doc.id);
    files[doc.id]!.now = "changed";
    vi.setSystemTime(Date.now() + 60_000);
    await platform.projects.put(doc);
    await keeper.catchUp(false);
    expect(written).toHaveLength(1);
    expect(keeper.store.getState().problems[doc.id]).toBe("The file was changed outside Rune.");
    await keeper.save(doc.id);
    expect(written.at(-1)?.over).toBe(true);
    expect(keeper.store.getState().problems).toEqual({});
  });

  it("never puts a project that lacks files in the place of a whole one", async () => {
    const { doc, platform, written, disk, keeper } = await device();
    await keeper.choose(doc.id);
    disk.missing = 2;
    vi.setSystemTime(Date.now() + 60_000);
    await platform.projects.put(doc);
    await keeper.catchUp(false);
    await expect(keeper.save(doc.id)).rejects.toThrow("2 files of this project");
    expect(written).toHaveLength(1);
    expect(keeper.store.getState().problems[doc.id]).toContain("not on this device");
    disk.missing = 0;
    await keeper.save(doc.id);
    expect(written).toHaveLength(2);
    expect(keeper.store.getState().problems).toEqual({});
  });

  it("does not try the same change again at every look", async () => {
    const { doc, platform, disk, keeper } = await device();
    const write = vi.spyOn(platform.projectFiles, "write");
    await keeper.choose(doc.id);
    disk.fails = "Another program has this file open.";
    vi.setSystemTime(Date.now() + 60_000);
    await platform.projects.put(doc);
    vi.setSystemTime(Date.now() + QUIET_MS);
    await keeper.catchUp(true);
    await keeper.catchUp(true);
    expect(write).toHaveBeenCalledTimes(2);
    disk.fails = "";
    vi.setSystemTime(Date.now() + AGAIN_MS);
    await keeper.catchUp(true);
    expect(write).toHaveBeenCalledTimes(3);
    expect(keeper.store.getState().problems).toEqual({});
  });

  it("says what went wrong, tries again, and forgets it when it worked", async () => {
    const { doc, platform, disk, keeper } = await device();
    await keeper.choose(doc.id);
    disk.fails = "The folder of this file is not there.";
    vi.setSystemTime(Date.now() + 60_000);
    await platform.projects.put(doc);
    await keeper.catchUp(false);
    expect(keeper.store.getState()).toMatchObject({
      writing: null,
      problems: { [doc.id]: "The folder of this file is not there." },
    });
    disk.fails = "";
    await keeper.catchUp(false);
    expect(keeper.store.getState().problems).toEqual({});
    await keeper.forget(doc.id);
    expect(keeper.store.getState().files).toEqual({});
  });
});
