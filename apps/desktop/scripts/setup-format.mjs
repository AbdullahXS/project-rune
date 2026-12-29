/**
 * What the Windows installer carries behind its program: blocks of files, a list, a mark. The program
 * that reads it is ../setup/src/payload.rs.
 */
import {
  closeSync,
  createReadStream,
  createWriteStream,
  openSync,
  readSync,
  statSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import { promisify } from "node:util";
import { crc32, deflateRaw, deflateRawSync, inflateRawSync } from "node:zlib";

const BLOCK = 4 * 1024 * 1024;
const MARK = "RUNEPAK1";
const pack = promisify(deflateRaw);

/** Where a program keeps the place of its signature, and that place: 0 when it is not signed. */
function signature(program) {
  if (program.length < 64 || program.toString("latin1", 0, 2) !== "MZ") return null;
  const header = program.readUInt32LE(0x3c);
  if (header + 200 > program.length) return null;
  if (program.toString("latin1", header, header + 4) !== "PE\0\0") return null;
  const table = { 267: 96, 523: 112 }[program.readUInt16LE(header + 24)];
  if (!table) return null;
  const entry = header + 24 + table + 4 * 8;
  return { entry, at: program.readUInt32LE(entry) };
}

/** Files in groups of about 4 MB, each group compressed. `files`: { path, bytes }. */
export async function compress(files) {
  const groups = [];
  let room = 0;
  for (const file of files) {
    if (file.bytes.length > room) {
      groups.push([]);
      room = BLOCK;
    }
    groups.at(-1).push(file);
    room -= file.bytes.length;
  }
  const packed = [];
  for (let i = 0; i < groups.length; i += availableParallelism())
    packed.push(
      ...(await Promise.all(
        groups.slice(i, i + availableParallelism()).map(async (group) => {
          const raw = Buffer.concat(group.map((f) => f.bytes));
          return { group, size: raw.length, crc: crc32(raw), bytes: await pack(raw, { level: 9 }) };
        }),
      )),
    );
  return packed;
}

/**
 * `update`: { base, kept } makes an update instead: `kept` are the files, { path, size, crc }, that
 * come from the installed version `base`. `toSign`: the file is signed afterwards.
 */
export async function writePackage(file, { program, version, packed, webview, update, toSign }) {
  const out = createWriteStream(file);
  let at = 0;
  const put = async (bytes) => {
    await new Promise((ok, no) => out.write(bytes, (e) => (e ? no(e) : ok())));
    at += bytes.length;
  };
  await put(program);
  const list = [`V ${version}`];
  if (update) list.push(`U ${update.base}`);
  for (const block of packed) {
    list.push(`B ${at} ${block.bytes.length} ${block.size} ${block.crc}`);
    for (const f of block.group) list.push(`F ${f.bytes.length} ${f.path}`);
    await put(block.bytes);
  }
  for (const f of update?.kept ?? []) list.push(`K ${f.size} ${f.crc} ${f.path}`);
  if (webview) {
    list.push(`W ${at} ${statSync(webview).size}`);
    for await (const part of createReadStream(webview)) await put(part);
  }
  const index = deflateRawSync(`${list.join("\n")}\n`);
  const tail = Buffer.alloc(24);
  tail.writeBigUInt64LE(BigInt(at), 0);
  tail.writeBigUInt64LE(BigInt(index.length), 8);
  tail.write(MARK, 16, "latin1");
  await put(index);
  // Windows puts a signature at a multiple of 8, right behind the mark.
  if (toSign) await put(Buffer.alloc((8 - ((at + tail.length) % 8)) % 8));
  await put(tail);
  await new Promise((ok, no) => out.end((e) => (e ? no(e) : ok())));
  return at;
}

/** Reads a whole installer: its version, its program, and its files one block at a time. */
export function readPackage(file) {
  const handle = openSync(file, "r");
  const read = (offset, length) => {
    const bytes = Buffer.alloc(length);
    if (readSync(handle, bytes, 0, length, offset) !== length)
      throw new Error(`${file} is cut off`);
    return bytes;
  };
  const { size } = statSync(file);
  const end = signature(read(0, Math.min(4096, size)))?.at || size;
  const tail = read(end - 24, 24);
  if (tail.toString("latin1", 16) !== MARK) throw new Error(`${file} is not an installer of Rune`);
  const lines = inflateRawSync(
    read(Number(tail.readBigUInt64LE(0)), Number(tail.readBigUInt64LE(8))),
  )
    .toString("utf8")
    .trim()
    .split("\n");
  const blocks = [];
  let version = "";
  for (const line of lines) {
    const [kind, ...rest] = line.split(" ");
    if (kind === "V") version = rest.join(" ");
    else if (kind === "U") throw new Error(`${file} is itself only an update`);
    else if (kind === "B") {
      const [offset, length, size, crc] = rest.map(Number);
      blocks.push({ offset, length, size, crc, files: [] });
    } else if (kind === "F")
      blocks.at(-1).files.push({ size: Number(rest[0]), path: rest.slice(1).join(" ") });
  }
  const program = read(0, Math.min(...blocks.map((b) => b.offset)));
  // The signature was made for the whole file. What is made of the program is signed anew.
  const signed = signature(program);
  if (signed) program.fill(0, signed.entry, signed.entry + 8);
  return {
    version,
    program,
    *files() {
      for (const block of blocks) {
        const raw = inflateRawSync(read(block.offset, block.length));
        if (crc32(raw) !== block.crc) throw new Error(`${file} is damaged`);
        let at = 0;
        for (const { size, path } of block.files) {
          yield { path, bytes: raw.subarray(at, at + size) };
          at += size;
        }
      }
    },
    close: () => closeSync(handle),
  };
}
