import { describe, expect, it } from "vitest";
import { inMemory, MemoryOut, Writer } from "../src/export/out.ts";

const bytes = async (blob: Blob) => [...new Uint8Array(await blob.arrayBuffer())];
const of = (...n: number[]) => new Uint8Array(n);

describe("a file made piece by piece", () => {
  it("takes pieces in order and changes what is there", async () => {
    const out = new MemoryOut();
    await out.write(of(1, 2, 3), 0);
    await out.write(of(4, 5, 6), 3);
    // Over the seam of two pieces, and beyond the end.
    await out.write(of(9, 9), 2);
    await out.write(of(7, 8, 8), 5);
    expect(await bytes(out.blob("x/y"))).toEqual([1, 2, 9, 9, 5, 7, 8, 8]);
    expect(out.blob("x/y").type).toBe("x/y");
  });

  it("keeps room for what is written later", async () => {
    const out = new MemoryOut();
    await out.write(of(1), 0);
    await out.write(of(5), 4);
    await out.write(of(2, 3), 1);
    expect(await bytes(out.blob(""))).toEqual([1, 2, 3, 0, 5]);
  });

  it("begins again, and may become shorter", async () => {
    const out = new MemoryOut();
    await out.write(of(1, 2, 3, 4), 0);
    await out.restart();
    await out.write(of(7), 0);
    expect(await bytes(out.blob(""))).toEqual([7]);
  });

  it("says afterwards what the disk said", async () => {
    const full = new DOMException("no room", "QuotaExceededError");
    const writer = new Writer({
      write: async () => Promise.reject(full),
      restart: async () => {},
    });
    await expect(writer.write(of(1))).rejects.toBe(full);
    await expect(writer.write(of(2))).rejects.toBe(full);
    expect(writer.failure?.error).toBe(full);
  });

  it("makes a whole file of it", async () => {
    const blob = await inMemory(async (out) => {
      const writer = new Writer(out);
      await writer.write(of(1, 2));
      await writer.write(of(3));
      return "video/mp4";
    });
    expect([blob.type, await bytes(blob)]).toEqual(["video/mp4", [1, 2, 3]]);
  });
});
