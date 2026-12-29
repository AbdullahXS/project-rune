import { describe, expect, it, vi } from "vitest";
import { StorageFullError } from "../../platform/types.ts";
import { appFile, type Call, pickedFile } from "./file.ts";

const of = (...n: number[]) => new Uint8Array(n);

/** The other side of the Windows app, with the rules of `upload_append`. */
function rust(more: { full?: number; cancel?: "begin" | "commit" } = {}) {
  let held: number[] = [];
  const state = { file: null as number[] | null, aborted: false, asked: "" };
  const call: Call = async (command, args, options) => {
    const h = options?.headers ?? {};
    if (command === "save_begin") {
      state.asked = h["x-name"] ?? "";
      return more.cancel === "begin" ? null : 7;
    }
    if (command === "save_commit") {
      if (more.cancel === "commit") return false;
      state.file = held;
      return true;
    }
    if (command === "upload_abort") {
      state.aborted = true;
      return;
    }
    expect([command, h["x-id"]]).toEqual(["upload_append", "7"]);
    const data = [...(args as Uint8Array)];
    if (more.full !== undefined && held.length + data.length > more.full) {
      throw "There is not enough free space on this device to store this file.";
    }
    if (h["x-restart"]) {
      expect(h["x-at"]).toBeUndefined();
      held = data;
    } else if (h["x-at"] !== undefined) {
      const at = Number(h["x-at"]);
      if (at + data.length > held.length) throw "beyond the end";
      held.splice(at, data.length, ...data);
    } else held.push(...data);
  };
  return { call, state };
}

describe("a film in the Windows app", () => {
  it("is appended, and its beginning written over at the end", async () => {
    const { call, state } = rust();
    const file = await appFile(call, "Ä.mp4");
    await file?.write(of(1, 2), 0);
    // Room for the list of pictures, which is known last.
    await file?.write(of(9, 9), 6);
    await file?.write(of(3, 4, 5), 2);
    // One piece that changes the end and goes on after it.
    await file?.write(of(7, 7, 7), 7);
    expect(await file?.finish("video/mp4")).toBe(true);
    expect(state.file).toEqual([1, 2, 3, 4, 5, 0, 9, 7, 7, 7]);
    expect(state.asked).toBe("c3842e6d7034");
  });

  it("begins again without asking where a second time", async () => {
    const { call, state } = rust();
    const file = await appFile(call, "a.mp4");
    await file?.write(of(1, 2, 3, 4), 0);
    await file?.restart();
    await file?.write(of(5), 0);
    await file?.write(of(6), 1);
    await file?.finish("");
    expect(state.file).toEqual([5, 6]);
  });

  it("is nothing when the person cancels, before or after", async () => {
    expect(await appFile(rust({ cancel: "begin" }).call, "a")).toBeNull();
    const file = await appFile(rust({ cancel: "commit" }).call, "a");
    expect(await file?.finish("")).toBe(false);
  });

  it("says that the disk is full, and leaves nothing", async () => {
    const { call, state } = rust({ full: 3 });
    const file = await appFile(call, "a");
    await file?.write(of(1, 2), 0);
    await expect(file?.write(of(3, 4), 2)).rejects.toBeInstanceOf(StorageFullError);
    await file?.discard();
    expect(state).toMatchObject({ aborted: true, file: null });
  });
});

describe("a film in a file chosen in the browser", () => {
  const handle = (size: number) => {
    const stream = {
      write: vi.fn(async () => {}),
      truncate: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      abort: vi.fn(async () => {}),
    };
    return {
      stream,
      getFile: async () => new File([new Uint8Array(size)], "a"),
      createWritable: vi.fn(async () => stream),
      remove: vi.fn(async () => {}),
    };
  };

  it("is written where it belongs", async () => {
    const h = handle(0);
    const file = await pickedFile(h);
    await file.write(of(1), 0);
    await file.restart();
    await file.write(of(2), 0);
    await file.finish("");
    expect(h.createWritable).toHaveBeenCalledTimes(1);
    expect(h.stream.truncate).toHaveBeenCalledWith(0);
    expect(h.stream.write).toHaveBeenLastCalledWith({ type: "write", data: of(2), position: 0 });
    expect(h.stream.close).toHaveBeenCalled();
  });

  it("leaves an older file alone when it is thrown away, and no empty one", async () => {
    const [fresh, old] = [handle(0), handle(5)];
    for (const h of [fresh, old]) {
      const file = await pickedFile(h);
      await file.write(of(1), 0);
      await file.discard();
      expect(h.stream.abort).toHaveBeenCalled();
    }
    expect(fresh.remove).toHaveBeenCalled();
    expect(old.remove).not.toHaveBeenCalled();
  });

  it("leaves no empty file when the disk was too full to begin", async () => {
    const h = handle(0);
    h.createWritable.mockRejectedValueOnce(new DOMException("No room", "QuotaExceededError"));
    const file = await pickedFile(h);
    await expect(file.write(of(1), 0)).rejects.toBeInstanceOf(StorageFullError);
    await file.discard();
    expect(h.remove).toHaveBeenCalled();
  });
});
