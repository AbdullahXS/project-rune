// @vitest-environment node
import { expect, it } from "vitest";
import { isWhole, writeInPlace } from "./private-file.ts";

/** A file as a worker's `createSyncAccessHandle` gives it, taking at most `most` bytes at once. */
function fake(most = Number.POSITIVE_INFINITY) {
  let bytes = new Uint8Array(0);
  let open = true;
  return {
    write(data: Uint8Array, { at }: { at: number }) {
      const part = data.subarray(0, most);
      const next = new Uint8Array(Math.max(bytes.length, at + part.length));
      next.set(bytes);
      next.set(part, at);
      bytes = next;
      return part.length;
    },
    truncate(size: number) {
      bytes = bytes.slice(0, size);
    },
    flush() {},
    close() {
      open = false;
    },
    get blob() {
      return new Blob([bytes]);
    },
    get open() {
      return open;
    },
  };
}
const data = Uint8Array.from({ length: 40 }, (_, i) => i + 1);

it("writes pieces in any order, also into a file that takes few bytes at once", async () => {
  const file = fake(7);
  const out = writeInPlace(file).getWriter();
  await out.write({ data: data.slice(20), position: 20 });
  await out.write({ data: data.slice(0, 5), position: 0 });
  await out.write({ data: data.slice(5, 20), position: 5 });
  await out.close();
  expect(new Uint8Array(await file.blob.arrayBuffer())).toEqual(data);
  expect(await isWhole(file.blob)).toBe(true);
  expect(file.open).toBe(false);
});

it("leaves a file that was not finished without its beginning", async () => {
  const file = fake();
  const out = writeInPlace(file).getWriter();
  await out.write({ data, position: 0 });
  expect(await isWhole(file.blob)).toBe(false);
  await out.abort();
  expect(await isWhole(file.blob)).toBe(false);
  expect(file.open).toBe(false);
});
