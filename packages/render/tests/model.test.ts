import type { FrameShape3D } from "@rune/motion";
import { type BufferGeometry, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { checkGlb, ModelError, pictureSize } from "../src/scene/solids/glb.ts";
import { openModel } from "../src/scene/solids/model.ts";
import { primitive } from "../src/scene/solids/primitives.ts";

/** A quad 2 wide and 1 high, as an exporter would write it. */
const quad = () => ({
  asset: { version: "2.0" },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, translation: [5, 0, 0], name: "Label" }] as Record<string, unknown>[],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
  materials: [{ name: "Paper" }],
  accessors: [
    { bufferView: 0, componentType: 5126, count: 4, type: "VEC3", min: [0, 0, 0], max: [2, 1, 0] },
    { bufferView: 1, componentType: 5123, count: 6, type: "SCALAR" },
  ],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: 48 },
    { buffer: 0, byteOffset: 48, byteLength: 12 },
  ],
  buffers: [{ byteLength: 60 }] as Record<string, unknown>[],
});
function glb(json: object): Uint8Array {
  const bin = new Uint8Array(60);
  new Float32Array(bin.buffer, 0, 12).set([0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0]);
  new Uint16Array(bin.buffer, 48, 6).set([0, 1, 2, 0, 2, 3]);
  const raw = new TextEncoder().encode(JSON.stringify(json));
  const text = new Uint8Array(Math.ceil(raw.length / 4) * 4).fill(0x20);
  text.set(raw);
  const out = new Uint8Array(28 + text.length + bin.length);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, text.length, 0x4e4f534a].forEach((v, i) => {
    view.setUint32(i * 4, v, true);
  });
  out.set(text, 20);
  view.setUint32(20 + text.length, bin.length, true);
  view.setUint32(24 + text.length, 0x004e4942, true);
  out.set(bin, 28 + text.length);
  return out;
}

describe("models from outside", () => {
  it("open in the middle with the longest side 1, and tell their parts", async () => {
    const { parts, stats, warnings } = await openModel(glb(quad()));
    expect(stats).toEqual({ triangles: 2, parts: ["Paper"], size: [2, 1, 0] });
    expect(warnings).toEqual([]);
    expect(parts[0]?.matrix.slice(12, 15)).toEqual([-0.5, -0.25, 0]);
    expect(parts[0]?.geometry.getAttribute("normal").getZ(0)).toBe(1);
  });

  it("lose what Rune does not know, and say so", () => {
    const json = { ...quad(), animations: [{}], extensionsUsed: ["VENDOR_script"] };
    json.nodes[0] = { ...json.nodes[0], extensions: { VENDOR_script: { run: "x" } }, extras: 1 };
    const { bytes, warnings } = checkGlb(glb(json));
    expect(warnings.join(" ")).toMatch(/animation.*VENDOR_script/);
    const text = new TextDecoder().decode(bytes);
    expect(text).not.toMatch(/"run"|extras|animations|VENDOR/);
  });

  const cases: [string, (j: ReturnType<typeof quad>) => object, RegExp][] = [
    [
      "outside addresses",
      (j) => ({ ...j, buffers: [{ byteLength: 60, uri: "https://x.test/a" }] }),
      /other files/,
    ],
    ["pictures elsewhere", (j) => ({ ...j, images: [{ uri: "file:///c:/x.png" }] }), /other files/],
    ["Draco", (j) => ({ ...j, extensionsRequired: ["KHR_draco_mesh_compression"] }), /Draco/],
    [
      "a part inside itself",
      (j) => ({ ...j, nodes: [{ children: [1] }, { children: [0] }] }),
      /nested/,
    ],
    [
      "a view past the end",
      (j) => ({ ...j, bufferViews: [{ buffer: 0, byteOffset: 50, byteLength: 48 }] }),
      /complete/,
    ],
    [
      "too many triangles",
      (j) => ({ ...j, accessors: [j.accessors[0], { ...j.accessors[1], count: 6e7 }] }),
      /10 million/,
    ],
    ["a disguised picture", (j) => ({ ...j, images: [{ bufferView: 0 }] }), /not PNG/],
  ];
  it.each(cases)("refuse %s", (_, change, words) => {
    expect(() => checkGlb(glb(change(quad())))).toThrow(words);
  });

  it("refuse damaged files with a sentence, wherever they are cut or changed", async () => {
    const whole = glb(quad());
    for (let length = 0; length < whole.length; length += 7) {
      expect(() => checkGlb(whole.slice(0, length)), `${length}`).toThrow(ModelError);
    }
    for (let i = 0; i < 300; i++) {
      const broken = whole.slice();
      broken[(i * 7919) % whole.length] = (i * 31) & 255;
      await openModel(broken).catch((e) => expect(e).toBeInstanceOf(ModelError));
    }
  });

  it("read the size of a picture from its head", () => {
    const png = new Uint8Array(40);
    new DataView(png.buffer).setUint32(0, 0x89504e47);
    new DataView(png.buffer).setUint32(16, 9000);
    new DataView(png.buffer).setUint32(20, 10);
    expect(pictureSize(png)).toEqual([9000, 10]);
    expect(pictureSize(new Uint8Array(40))).toBeNull();
  });
});

describe("basic bodies", () => {
  const volumes: Record<Extract<FrameShape3D, { type: "shape" }>["shape"], number> = {
    box: 200 * 100 * 60,
    sphere: (Math.PI / 6) * 200 * 100 * 60,
    cylinder: (Math.PI / 4) * 200 * 60 * 100,
    cone: (Math.PI / 12) * 200 * 60 * 100,
    torus: 0,
    capsule: 0,
  };
  const measure = (g: BufferGeometry) => {
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    const index = g.getIndex()?.array ?? [];
    let volume = 0;
    let wrong = 0;
    const at = (i: number) => new Vector3().fromBufferAttribute(p, i);
    for (let i = 0; i < index.length; i += 3) {
      const ids = [index[i], index[i + 1], index[i + 2]] as [number, number, number];
      const [a, b, c] = ids.map(at) as [Vector3, Vector3, Vector3];
      volume += a.dot(b.clone().cross(c)) / 6;
      const face = b.clone().sub(a).cross(c.clone().sub(a));
      const mean = ids.reduce(
        (s, id) => s.add(new Vector3().fromBufferAttribute(n, id)),
        new Vector3(),
      );
      if (face.length() > 1e-3 && face.dot(mean) <= 0) wrong++;
    }
    g.computeBoundingBox();
    const size = (g.boundingBox?.getSize(new Vector3()).toArray() ?? []).map((v) => Math.round(v));
    return { volume, wrong, size, finite: [...p.array, ...n.array].every(Number.isFinite) };
  };

  it.each(Object.keys(volumes) as (keyof typeof volumes)[])(
    "%s fills its box and faces outward",
    (shape) => {
      for (const radius of [0, 12, 1e4]) {
        for (const copies of [1, 5000]) {
          const g = primitive(
            { type: "shape", shape, size: [200, 100, 60], radius, material: "" },
            copies,
          );
          const got = measure(g);
          expect(got, `${radius}/${copies}`).toMatchObject({
            wrong: 0,
            finite: true,
            size: [200, 100, 60],
          });
          const sharp = volumes[shape];
          if (sharp) expect(got.volume / sharp).toBeGreaterThan(radius < 20 ? 0.9 : 0.4);
          if (sharp) expect(got.volume / sharp).toBeLessThan(1.001);
          expect(got.volume).toBeGreaterThan(0);
        }
      }
    },
  );
});
