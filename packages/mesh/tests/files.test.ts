import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  area,
  bevel,
  drawable,
  fromTriangles,
  type Mesh,
  MeshError,
  meshIssues,
  type OutObject,
  readMesh,
  readObj,
  shape,
  volume,
  writeGlb,
  writeMesh,
  writeObj,
  writeStl,
} from "../src/index.ts";

const HERE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const text = (s: string) => new TextEncoder().encode(s);
const out = (mesh: Mesh, matrix = HERE): OutObject => ({
  name: "Part",
  mesh,
  matrix,
  materials: [
    { name: "Red", color: [1, 0, 0, 1], metal: 0, rough: 0.5 },
    { name: "Blue", color: [0, 0, 1, 1], metal: 1, rough: 0.2 },
  ],
});

describe("own file", () => {
  it("comes back as it was", () => {
    const base = shape("cylinder", [2, 3, 2], 16);
    const mesh = bevel(
      base,
      { mode: "edge", ids: [base.edge(0)] },
      { width: 0.1, segments: 3 },
    ).mesh;
    const marked = mesh.with({
      material: Uint16Array.from({ length: mesh.faceCount }, (_, i) => i % 3),
      marks: new Uint8Array(mesh.cornerCount).fill(2),
    });
    const back = readMesh(writeMesh(marked));
    expect(back.corners).toEqual(marked.corners);
    expect(back.twin).toEqual(marked.twin);
    expect(back.marks).toEqual(marked.marks);
    expect(back.material).toEqual(marked.material);
    expect(back.uv).toEqual(marked.uv);
    expect(volume(back)).toBeCloseTo(volume(marked), 5);
  });
  it("never opens a damaged file into a broken mesh", () => {
    const good = writeMesh(shape("cone", [2, 2, 2], 12));
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.nat(good.length - 1), fc.nat(255)), { minLength: 1, maxLength: 6 }),
        fc.option(fc.nat(good.length)),
        (changes, end) => {
          const bytes = good.slice(0, end ?? good.length);
          for (const [at, v] of changes) if (at < bytes.length) bytes[at] = v;
          try {
            expect(meshIssues(readMesh(bytes))).toEqual([]);
          } catch (error) {
            if (!(error instanceof MeshError)) throw error;
          }
        },
      ),
      { numRuns: 2000, seed: 5 },
    );
  });
});

describe("OBJ", () => {
  it("keeps faces, textures and materials both ways", () => {
    const box = shape("box", [2, 2, 2]);
    const mesh = box.with({ material: Uint16Array.from([0, 0, 1, 1, 0, 1]) });
    const back = readObj(writeObj([out(mesh)]));
    expect(back.materials).toEqual(["Red", "Blue"]);
    expect(back.mesh.faceCount).toBe(6);
    expect(back.mesh.closed).toBe(true);
    expect(volume(back.mesh)).toBeCloseTo(8);
    // A mirrored object still has its outside outside.
    const mirrored = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];
    expect(volume(readObj(writeObj([out(mesh, mirrored)])).mesh)).toBeCloseTo(8);
  });
  it("turns faces that look the wrong way", () => {
    const { mesh } = readObj(
      text("v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 3 2\nf 1 2 4\nf 2 3 4\nf 1 3 4\n"),
    );
    expect(mesh.closed).toBe(true);
    expect(volume(mesh)).toBeCloseTo(1 / 6);
  });
  it("reads backward numbers and long lines", () => {
    expect(
      readObj(text("v 0 0 0\r\nv 1 0 0\r\nv 0 1 0\r\nf -3 -2 \\\r\n -1\r\n")).mesh.faceCount,
    ).toBe(1);
  });
  it("refuses what is no mesh with words", () => {
    for (const bad of [
      "",
      "hello",
      "v 0 0\nf 1 1 1",
      "v 0 0 0\nf 1 2 3",
      "v nan 0 0",
      "v 1e99 0 0",
    ]) {
      expect(() => readObj(text(bad))).toThrow(MeshError);
    }
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom(..."vft 0123-./\n"), maxLength: 200 }), (s) => {
        try {
          expect(meshIssues(readObj(text(s)).mesh)).toEqual([]);
        } catch (error) {
          if (!(error instanceof MeshError)) throw error;
        }
      }),
      { numRuns: 1000, seed: 5 },
    );
  });
});

describe("triangles", () => {
  it("become the faces they were cut from", () => {
    for (const [name, sides, faces] of [
      ["box", 32, 6],
      ["cylinder", 24, 26],
    ] as const) {
      const mesh = shape(name, [2, 2, 2], sides);
      const { positions, index, uvs } = drawable(mesh);
      const back = fromTriangles({ positions, index, uvs });
      expect(meshIssues(back)).toEqual([]);
      expect(back.closed).toBe(true);
      expect(back.faceCount).toBe(faces);
      expect(volume(back)).toBeCloseTo(volume(mesh), 4);
    }
  });
  it("become faces with four sides on a smooth body", () => {
    const ball = shape("sphere", [2, 2, 2], 24);
    const { positions, index, uvs, normals } = drawable(ball);
    const back = fromTriangles({ positions, index, uvs, normals });
    const four = Array.from({ length: back.faceCount }, (_, f) => back.sides(f)).filter(
      (n) => n === 4,
    );
    expect(four.length / back.faceCount).toBeGreaterThan(0.8);
    expect(area(back)).toBeCloseTo(area(ball), 1);
  });
});

describe("files for others", () => {
  it("writes a whole STL and a glTF with sound numbers", () => {
    const mesh = shape("box", [2, 2, 2]);
    const stl = writeStl([out(mesh)]);
    expect(stl.length).toBe(84 + 12 * 50);
    const glb = writeGlb([out(mesh.with({ material: Uint16Array.from([0, 0, 1, 1, 0, 1]) }))]);
    const view = new DataView(glb.buffer);
    expect(view.getUint32(8, true)).toBe(glb.length);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))),
    );
    expect(json.meshes[0].primitives).toHaveLength(2);
    expect(json.materials.map((m: { name: string }) => m.name)).toEqual(["Red", "Blue"]);
    expect(json.buffers[0].byteLength).toBe(glb.length - 28 - view.getUint32(12, true));
  });
});
