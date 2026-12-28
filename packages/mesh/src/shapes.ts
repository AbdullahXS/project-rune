import { buildMesh, type FaceDraft, type Mesh, SEAM } from "./mesh.ts";
import type { V3 } from "./vec.ts";

/** Basic bodies with clean four-sided faces, ready to be edited. Their middle is at 0. */
export type ShapeName = "box" | "sphere" | "cylinder" | "cone" | "torus" | "capsule" | "plane";

const list = (smooth: boolean) => {
  const faces: FaceDraft[] = [];
  const add = (points: number[], uv: number[], own = smooth, marks?: number[]) =>
    faces.push({ points, uv, marks, material: 0, smooth: own });
  return { faces, add };
};

/** Rows of points around the upright axis, each a height and a radius; radius 0 is one point. */
function turned(rows: readonly [number, number][], steps: number, size: V3, closed: boolean): Mesh {
  const points: number[] = [];
  const { faces, add } = list(true);
  const at = rows.map(([y, r]) => {
    const first = points.length / 3;
    const count = r === 0 ? 1 : steps;
    for (let i = 0; i < count; i++) {
      const a = (i / steps) * 2 * Math.PI;
      points.push(Math.sin(a) * r * size[0], y * size[1], Math.cos(a) * r * size[2]);
    }
    return (i: number) => first + (r === 0 ? 0 : i % steps);
  });
  const last = rows.length - (closed ? 0 : 1);
  for (let j = 0; j < last; j++) {
    const [low, high] = [at[j]!, at[(j + 1) % rows.length]!];
    const [v0, v1] = [j / last, (j + 1) / last];
    const [r0, r1] = [rows[j]![1], rows[(j + 1) % rows.length]![1]];
    for (let i = 0; i < steps; i++) {
      const [u0, u1] = [i / steps, (i + 1) / steps];
      const middle = (u0 + u1) / 2;
      const side = i === steps - 1 ? SEAM : 0;
      const before = i === 0 ? SEAM : 0;
      if (r0 === 0) {
        add([low(i), high(i + 1), high(i)], [middle, v0, u1, v1, u0, v1], true, [side, 0, before]);
      } else if (r1 === 0) {
        add([low(i), low(i + 1), high(i)], [u0, v0, u1, v0, middle, v1], true, [0, side, before]);
      } else {
        add([low(i), low(i + 1), high(i + 1), high(i)], [u0, v0, u1, v0, u1, v1, u0, v1], true, [
          0,
          side,
          0,
          before,
        ]);
      }
    }
  }
  return buildMesh(points, faces).mesh;
}

/** A flat many-sided face at the end of a body. */
function capped(mesh: Mesh, steps: number, ends: readonly { first: number; up: boolean }[]): Mesh {
  const faces: (FaceDraft | null)[] = [];
  for (let f = 0; f < mesh.faceCount; f++) {
    const [a, b] = [mesh.starts[f]!, mesh.starts[f + 1]!];
    faces.push({
      points: mesh.loop(f),
      uv: Array.from(mesh.uv!.subarray(a * 2, b * 2)),
      marks: Array.from(mesh.marks.subarray(a, b)),
      material: 0,
      smooth: true,
    });
  }
  for (const { first, up } of ends) {
    const ids = Array.from({ length: steps }, (_, i) => first + (up ? i : steps - 1 - i));
    faces.push({
      points: ids,
      uv: ids.flatMap((id) => {
        const a = ((id - first) / steps) * 2 * Math.PI;
        return [0.5 + Math.sin(a) / 2, 0.5 - ((up ? 1 : -1) * Math.cos(a)) / 2];
      }),
      marks: ids.map(() => SEAM),
      material: 0,
      smooth: false,
    });
  }
  return buildMesh(mesh.points, faces).mesh;
}

export function shape(name: ShapeName, size: V3, steps = 32, cuts = 1): Mesh {
  const [w, h, d] = size;
  switch (name) {
    case "box":
      return box(size, cuts);
    case "plane": {
      const { faces, add } = list(false);
      const points: number[] = [];
      const n = cuts;
      for (let j = 0; j <= n; j++) {
        for (let i = 0; i <= n; i++) points.push((i / n - 0.5) * w, (j / n - 0.5) * h, 0);
      }
      const id = (i: number, j: number) => j * (n + 1) + i;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const [u0, u1, v0, v1] = [i / n, (i + 1) / n, j / n, (j + 1) / n];
          add(
            [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)],
            [u0, v0, u1, v0, u1, v1, u0, v1],
          );
        }
      }
      return buildMesh(points, faces).mesh;
    }
    case "sphere": {
      const rings = Math.max(3, Math.round(steps / 2));
      const rows = Array.from({ length: rings + 1 }, (_, j): [number, number] => {
        const a = (j / rings) * Math.PI;
        return [-Math.cos(a) / 2, j === 0 || j === rings ? 0 : Math.sin(a) / 2];
      });
      return turned(rows, steps, size, false);
    }
    case "cylinder": {
      const body = turned(
        Array.from({ length: cuts + 1 }, (_, j) => [j / cuts - 0.5, 0.5]),
        steps,
        size,
        false,
      );
      return capped(body, steps, [
        { first: 0, up: false },
        { first: cuts * steps, up: true },
      ]);
    }
    case "cone":
      return capped(
        turned(
          [
            [-0.5, 0.5],
            [0.5, 0],
          ],
          steps,
          size,
          false,
        ),
        steps,
        [{ first: 0, up: false }],
      );
    case "torus": {
      // Lies upright like Rune's own torus: the hole looks along z.
      const tube = Math.min(d / 2, Math.min(w, h) * 0.18);
      const k = Math.min(w, h);
      const ring = k / 2 - tube;
      const across = Math.max(6, Math.round(steps / 2));
      const rows = Array.from({ length: across }, (_, j): [number, number] => {
        const a = (j / across) * 2 * Math.PI;
        return [(-Math.cos(a) * tube) / 1, ring + Math.sin(a) * tube];
      });
      const flat = turned(rows, steps, [1, 1, 1], true);
      const points = flat.points.slice();
      for (let i = 0; i < points.length; i += 3) {
        const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!];
        points.set([(x * w) / k, (-z * h) / k, (y * d) / 2 / tube], i);
      }
      return flat.withPoints(points);
    }
    case "capsule": {
      const r = Math.min(w, d, h) / 2;
      const quarter = Math.max(2, Math.round(steps / 4));
      const straight = h / 2 - r;
      const cap = (sign: number) =>
        Array.from({ length: quarter + 1 }, (_, j): [number, number] => {
          const a = (j / quarter) * (Math.PI / 2);
          return [sign * (straight + Math.cos(a) * r), j === 0 ? 0 : Math.sin(a) * r];
        });
      const top = cap(1).reverse();
      const rows = [...cap(-1), ...(straight > r * 1e-3 ? top : top.slice(1))];
      return turned(rows, steps, [w / 2 / r, 1, d / 2 / r], false);
    }
  }
}

function box([w, h, d]: V3, n: number): Mesh {
  const points: number[] = [];
  const ids = new Map<string, number>();
  const { faces, add } = list(false);
  const point = (x: number, y: number, z: number) => {
    const key = `${x},${y},${z}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = points.length / 3;
      ids.set(key, id);
      points.push((x / n - 0.5) * w, (y / n - 0.5) * h, (z / n - 0.5) * d);
    }
    return id;
  };
  // Each side as its left and its right edge see it, so that pictures stand upright.
  const sides: ((i: number, j: number) => [number, number, number])[] = [
    (i, j) => [i, j, n],
    (i, j) => [n - i, j, 0],
    (i, j) => [n, j, n - i],
    (i, j) => [0, j, i],
    (i, j) => [i, n, n - j],
    (i, j) => [i, 0, j],
  ];
  for (const side of sides) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const [u0, u1, v0, v1] = [i / n, (i + 1) / n, j / n, (j + 1) / n];
        add(
          [side(i, j), side(i + 1, j), side(i + 1, j + 1), side(i, j + 1)].map((p) => point(...p)),
          [u0, v0, u1, v0, u1, v1, u0, v1],
          false,
          [j === 0, i === n - 1, j === n - 1, i === 0].map((edge) => (edge ? SEAM : 0)),
        );
      }
    }
  }
  return buildMesh(points, faces).mesh;
}
