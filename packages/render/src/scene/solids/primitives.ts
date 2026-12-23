import type { FrameShape3D } from "@rune/motion";
import {
  type BufferGeometry,
  CapsuleGeometry,
  LatheGeometry,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { extrude } from "./extrude.ts";
import type { Ring } from "./outline.ts";

type Shape = Extract<FrameShape3D, { type: "shape" }>;

/** Pieces of a full turn. Thousands of copies are small in the picture and need fewer. */
const around = (copies: number) => (copies > 2000 ? 24 : copies > 100 ? 48 : 128);

/** Profiles from the bottom to the top, turned around the upright axis; edges between them stay sharp. */
const lathe = (profiles: [number, number][][], steps: number): BufferGeometry =>
  mergeGeometries(
    profiles.map(
      (p) =>
        new LatheGeometry(
          p.map(([x, y]) => new Vector2(x, y)),
          steps,
        ),
    ),
  );

const arc = (cx: number, cy: number, r: number, from: number, to: number): [number, number][] =>
  Array.from({ length: 9 }, (_, i) => {
    const a = ((from + ((to - from) * i) / 8) * Math.PI) / 180;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });

/** A basic body filling the box of `size`, its middle at 0. */
export function primitive({ shape, size, radius }: Shape, copies: number): BufferGeometry {
  const [w, h, d] = size.map((v) => Math.max(Math.abs(v), 1e-3)) as [number, number, number];
  const steps = around(copies);
  switch (shape) {
    case "box": {
      const r = Math.min(radius, w / 2, h / 2, d / 2);
      const segments = copies > 100 ? 3 : 8;
      if (r < 1e-3) {
        const ring: Ring = [
          [-w / 2, -h / 2],
          [w / 2, -h / 2],
          [w / 2, h / 2],
          [-w / 2, h / 2],
        ];
        return extrude([ring], { depth: d, unit: Math.max(w, h) });
      }
      return roundedBox(w, h, d, r, segments);
    }
    case "sphere":
      return new SphereGeometry(0.5, steps, steps / 2).scale(w, h, d);
    case "cylinder": {
      const r = Math.min(radius, 0.5 * Math.min(w, d), h / 2);
      const R = Math.min(w, d) / 2;
      const profile: [number, number][][] =
        r < 1e-3
          ? [
              [
                [0, -h / 2],
                [R, -h / 2],
              ],
              [
                [R, -h / 2],
                [R, h / 2],
              ],
              [
                [R, h / 2],
                [0, h / 2],
              ],
            ]
          : [
              [
                [0, -h / 2],
                ...arc(R - r, -h / 2 + r, r, -90, 0),
                ...arc(R - r, h / 2 - r, r, 0, 90),
                [0, h / 2],
              ],
            ];
      return lathe(profile, steps).scale(w / (2 * R), 1, d / (2 * R));
    }
    case "cone":
      return lathe(
        [
          [
            [0, -h / 2],
            [0.5, -h / 2],
          ],
          [
            [0.5, -h / 2],
            [0, h / 2],
          ],
        ],
        steps,
      ).scale(w, 1, d);
    case "torus": {
      // Thicker than this the hole would close.
      const tube = Math.min(d / 2, Math.min(w, h) * 0.18);
      const ring = Math.min(w, h) / 2 - tube;
      const k = Math.min(w, h);
      return new TorusGeometry(ring, tube, steps / 2, steps).scale(w / k, h / k, d / 2 / tube);
    }
    case "capsule": {
      const r = Math.min(w, d, h) / 2;
      return new CapsuleGeometry(r, h - 2 * r, steps / 4, steps).scale(w / 2 / r, 1, d / 2 / r);
    }
  }
}

/** A box with round edges: every corner of a finely cut box is moved onto the rounding. */
function roundedBox(w: number, h: number, d: number, r: number, segments: number): BufferGeometry {
  const half = [w / 2, h / 2, d / 2] as const;
  const cuts = (length: number) => {
    const inner = length / 2 - r;
    const bend = Array.from({ length: segments + 1 }, (_, i) => {
      const a = (i / segments) * (Math.PI / 4);
      return Math.tan(a) * r;
    });
    const out = bend.map((b) => inner + b);
    return [...out.map((v) => -v).reverse(), ...out];
  };
  const faces: BufferGeometry[] = [];
  const axes = [
    [0, 1, 2],
    [1, 2, 0],
    [2, 0, 1],
  ] as const;
  for (const [u, v, n] of axes) {
    for (const side of [1, -1]) {
      const us = cuts(half[u] * 2);
      const vs = cuts(half[v] * 2);
      const face = new PlaneGeometry(1, 1, us.length - 1, vs.length - 1);
      const position = face.getAttribute("position");
      const normal = face.getAttribute("normal");
      const uv = face.getAttribute("uv");
      for (let j = 0; j < vs.length; j++) {
        for (let i = 0; i < us.length; i++) {
          const id = j * us.length + i;
          const p = [0, 0, 0];
          // Rows run from the top down; mirroring one direction keeps the other side facing out.
          p[u] = (us[i] as number) * side;
          p[v] = vs[vs.length - 1 - j] as number;
          p[n] = half[n] * side;
          const core = p.map((c, k) => {
            const inner = (half[k] as number) - r;
            return Math.min(inner, Math.max(-inner, c));
          });
          const out = p.map((c, k) => c - (core[k] as number));
          const size = Math.hypot(...out) || 1;
          const dir = out.map((c) => c / size) as [number, number, number];
          const at = core.map((c, k) => c + (dir[k] as number) * r) as [number, number, number];
          position.setXYZ(id, ...at);
          normal.setXYZ(id, ...dir);
          const across = (us[i] as number) / (2 * half[u]) + 0.5;
          uv.setXY(id, across, (p[v] as number) / (2 * half[v]) + 0.5);
        }
      }
      faces.push(face);
    }
  }
  return mergeGeometries(faces);
}
export const plane = (width: number, height: number): BufferGeometry =>
  new PlaneGeometry(Math.max(width, 1e-3), Math.max(height, 1e-3));
