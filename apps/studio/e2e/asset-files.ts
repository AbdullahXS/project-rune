import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { deflateSync } from "node:zlib";
import {
  type Asset,
  commit,
  createComposition,
  createDocument,
  createId,
  createLayer,
  MESH_MIME,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { shape, writeMesh } from "@rune/mesh";
import { packRune } from "../src/features/rune-file.ts";
import { crc32 } from "../src/features/zip.ts";
import type { Page } from "./fixtures.ts";

/** Small real files of every kind, and projects that hold them. */

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
/** A picture with a slope from one colour to the other and a round spot, so that each differs. */
export function png(
  width: number,
  height: number,
  from: readonly number[],
  to: readonly number[],
  spot = [0.5, 0.5, 0.2],
): Buffer {
  const rows = Buffer.alloc(height * (1 + width * 3));
  const [cx = 0.5, cy = 0.5, r = 0.2] = spot;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = (x / width + y / height) / 2;
      const inside = Math.hypot(x / width - cx, ((y / height - cy) * height) / width) < r;
      const at = y * (1 + width * 3) + 1 + x * 3;
      for (let c = 0; c < 3; c++) {
        const v = (from[c] ?? 0) * (1 - t) + (to[c] ?? 0) * t;
        rows[at + c] = Math.round(inside ? 255 - v * 0.6 : v);
      }
    }
  }
  const part = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([u32(data.length), body, u32(crc32(body))]);
  };
  const head = Buffer.concat([u32(width), u32(height), Buffer.from([8, 2, 0, 0, 0])]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    part("IHDR", head),
    part("IDAT", deflateSync(rows)),
    part("IEND", Buffer.alloc(0)),
  ]);
}

export const svg = (colour = "#d9480f") =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><circle cx="60" cy="45" r="34" fill="${colour}"/><path d="M20 80 L60 12 L100 80 Z" fill="none" stroke="#1864ab" stroke-width="6"/></svg>`,
  );

export function wav(seconds = 1, tone = 220): Buffer {
  const rate = 24_000;
  const n = rate * seconds;
  const out = Buffer.alloc(44 + n * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + n * 2, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const swell = Math.sin((Math.PI * 3 * i) / n) ** 2;
    out.writeInt16LE(
      Math.round(24_000 * swell * Math.sin((2 * Math.PI * tone * i) / rate)),
      44 + i * 2,
    );
  }
  return out;
}

/** A pyramid as a binary glTF file. */
export function glb(): Buffer {
  const points = [
    [-1, 0, -1],
    [1, 0, -1],
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1.6, 0],
  ];
  const faces = [
    [0, 4, 1],
    [1, 4, 2],
    [2, 4, 3],
    [3, 4, 0],
    [0, 1, 2],
    [0, 2, 3],
  ];
  const position = new Float32Array(points.flat());
  const index = new Uint16Array(faces.flat());
  const data = Buffer.concat([Buffer.from(position.buffer), Buffer.from(index.buffer)]);
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.5, 0.1, 1] } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 5,
        type: "VEC3",
        min: [-1, 0, -1],
        max: [1, 1.6, 1],
      },
      { bufferView: 1, componentType: 5123, count: index.length, type: "SCALAR" },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: position.byteLength },
      { buffer: 0, byteOffset: position.byteLength, byteLength: index.byteLength },
    ],
    buffers: [{ byteLength: data.length }],
  };
  const pad = (b: Buffer, fill: number) =>
    Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const bin = pad(data, 0);
  const le = (...n: number[]) => {
    const b = Buffer.alloc(n.length * 4);
    n.forEach((v, i) => {
      b.writeUInt32LE(v, i * 4);
    });
    return b;
  };
  return Buffer.concat([
    le(0x46546c67, 2, 12 + 8 + text.length + 8 + bin.length),
    le(text.length, 0x4e4f534a),
    text,
    le(bin.length, 0x004e4942),
    bin,
  ]);
}

/** A bright sky over a dark ground. */
export function hdr(width = 64, height = 32): Buffer {
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sky = y < height / 2;
      pixels.set(sky ? [120, 160, 220, 129] : [90, 70, 50, 127], (y * width + x) * 4);
    }
  return Buffer.concat([
    Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`),
    pixels,
  ]);
}

export function cube(): Buffer {
  const lines = ['TITLE "Warm"', "LUT_3D_SIZE 2"];
  for (const b of [0, 1])
    for (const g of [0, 1])
      for (const r of [0, 1]) lines.push(`${Math.min(1, r * 0.9 + 0.1)} ${g * 0.92} ${b * 0.7}`);
  return Buffer.from(`${lines.join("\n")}\n`);
}

export const film = (name = "wide") =>
  readFileSync(new URL(`./files/${name}.webm`, import.meta.url));

export const font = () => {
  const { resolve } = createRequire(import.meta.url);
  const root = resolve("@fontsource-variable/geist/package.json").replace(/package\.json$/, "");
  return readFileSync(`${root}files/geist-latin-wght-normal.woff2`);
};

export const upload = (name: string, buffer: Buffer, mimeType = "application/octet-stream") => ({
  name,
  mimeType,
  buffer,
});

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export interface Holding {
  doc: RuneDocument;
  files: Map<string, Uint8Array>;
}

/** A picture asset with its file. */
export function picture(name: string, buffer: Buffer, extra: Partial<Asset> = {}) {
  const sha256 = sha(buffer);
  const asset = {
    id: createId("a"),
    kind: "image",
    name,
    origin: "upload",
    storage: {
      key: `local/${sha256}`,
      mime: "image/png",
      bytes: buffer.length,
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
      sha256,
    },
    ...extra,
  } as Asset;
  return { asset, sha256, buffer };
}
type Held = ReturnType<typeof picture>;

/** A project that shows `used` on its page and only holds `unused`. */
export function projectOf(
  name: string,
  used: readonly Held[],
  unused: readonly Held[] = [],
): Holding {
  const doc = createDocument({ name });
  const parentId = doc.pages[doc.pageOrder[0] ?? ""]?.rootId ?? "";
  const ops: Operation[] = [
    ...[...used, ...unused].map(({ asset }) => ({ type: "asset.add", params: { asset } })),
    {
      type: "node.insert",
      params: {
        parentId,
        node: {
          type: "section",
          name: "Pictures",
          children: used.map(({ asset }) => ({ type: "image", props: { assetId: asset.id } })),
        },
      },
    },
  ];
  const made = commit(doc, ops, { actor: "user" });
  if (!made.ok) throw new Error(made.error.message);
  return {
    doc: made.doc,
    files: new Map([...used, ...unused].map((h) => [h.sha256, new Uint8Array(h.buffer)])),
  };
}

/** The same project with an empty film in it. */
export function withFilm({ doc, files }: Holding): Holding {
  const composition = createComposition({ name: "Film", duration: 10, fps: 25 });
  const layer = createLayer(composition, "shape", {
    name: "Ground",
    props: { size: { v: [composition.width, composition.height] }, fill: { v: "#30343c" } },
  });
  const made = commit(
    doc,
    [
      { type: "composition.add", params: { composition } },
      { type: "layer.add", params: { compositionId: composition.id, layers: [layer] } },
    ] as Operation[],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  return { doc: made.doc, files };
}

/** Opens it from a file, as a person would. Ends in the editor. */
export async function openRune(page: Page, { doc, files }: Holding): Promise<void> {
  // Saving gives a download, as in browsers without a file dialog of their own.
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  await page.goto("/");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import .rune" }).click();
  const buffer = Buffer.from(await (await packRune(doc, files)).arrayBuffer());
  await (await chooser).setFiles({
    name: `${doc.meta.name}.rune`,
    mimeType: "application/zip",
    buffer,
  });
  await page.getByRole("button", { name: "Insert" }).waitFor();
}

/** An editable box, as the scene editor keeps one. */
export function meshBox(name = "Box") {
  const mesh = shape("box", [1, 1, 1]);
  const buffer = Buffer.from(writeMesh(mesh));
  const sha256 = sha(buffer);
  const asset = {
    id: createId("a"),
    kind: "mesh",
    name,
    origin: "drawn",
    storage: { key: `local/${sha256}`, mime: MESH_MIME, bytes: buffer.length, sha256 },
    stats: { points: mesh.pointCount, faces: mesh.faceCount },
  } as Asset;
  return { asset, sha256, buffer };
}
