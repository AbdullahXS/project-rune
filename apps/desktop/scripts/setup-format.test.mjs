/** node --test apps/desktop/scripts/setup-format.test.mjs */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

// Whoever runs this may have a certificate. These tests are about not having one.
delete process.env.RUNE_SIGN_CERTIFICATE;
const { compress, readPackage, writePackage } = await import("./setup-format.mjs");
const { sign, signs } = await import("./sign.mjs");

const dir = mkdtempSync(join(tmpdir(), "rune-setup-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** The least a program needs for Windows to find its signature. */
const program = Buffer.alloc(512);
program.write("MZ");
program.writeUInt32LE(128, 60);
program.write("PE\0\0", 128, "latin1");
program.writeUInt16LE(0x20b, 152);
const entry = 152 + 112 + 32;

const contents = (file) => {
  const setup = readPackage(file);
  const read = [...setup.files()].map((f) => `${f.path}=${f.bytes}`);
  setup.close();
  return { read, program: setup.program };
};

test("without a certificate nothing is signed and nothing is added", async () => {
  // Several lengths, since a signature wants multiples of 8.
  for (let length = 1; length <= 8; length += 1) {
    const file = join(dir, `plain-${length}.exe`);
    const packed = await compress([{ path: "one", bytes: Buffer.alloc(length, length) }]);
    await writePackage(file, { program, version: "1.2.3", packed, toSign: signs });
    const made = readFileSync(file);
    // Program, block, list, tail: each begins where the one before ends.
    const tail = made.subarray(-24);
    const at = Number(tail.readBigUInt64LE(0));
    assert.equal(at, program.length + packed[0].bytes.length);
    assert.equal(made.length, at + Number(tail.readBigUInt64LE(8)) + 24);
    assert.ok(made.subarray(0, 512).equals(program));

    sign(file);
    assert.ok(readFileSync(file).equals(made));
    assert.ok(contents(file).program.equals(program));
  }
});

test("a signed installer can still be read, and its program is taken without the signature", async () => {
  const file = join(dir, "signed.exe");
  const packed = await compress([{ path: "a/b", bytes: Buffer.from("one") }]);
  await writePackage(file, { program, version: "1.2.3", packed, toSign: true });
  const made = readFileSync(file);
  assert.equal(made.length % 8, 0);
  made.writeUInt32LE(made.length, entry);
  made.writeUInt32LE(40, entry + 4);
  writeFileSync(file, Buffer.concat([made, Buffer.alloc(40, 7)]));
  const read = contents(file);
  assert.deepEqual(read.read, ["a/b=one"]);
  assert.ok(read.program.equals(program));
});
