import { Mesh, SHARP } from "../mesh.ts";

/**
 * Catmull-Clark subdivision. Sharp edges and borders stay lines, three of them make a corner. The
 * links of the finer mesh follow from the numbers of the coarser one, so nothing has to be searched.
 */
export function refine(mesh: Mesh, levels: number, smoothly = true): Mesh {
  let at = mesh;
  for (let i = 0; i < levels; i++) at = once(at, smoothly);
  return levels > 0 && smoothly ? toLimit(at) : at;
}

/** How many times a mesh can be refined before it has more than `most` corners. */
export const levelsWithin = (mesh: Mesh, levels: number, most: number) =>
  Math.max(0, Math.min(levels, Math.floor(Math.log(most / mesh.cornerCount) / Math.log(4)) || 0));

function once(mesh: Mesh, smoothly: boolean): Mesh {
  const { points, corners, twin, starts, faceOf, pointCount, faceCount, cornerCount } = mesh;
  // Numbers of the new points: the old ones, then one per edge, then one per face.
  const edgeId = new Int32Array(cornerCount);
  let edges = 0;
  for (let h = 0; h < cornerCount; h++) {
    const t = twin[h]!;
    edgeId[h] = t >= 0 && t < h ? edgeId[t]! : pointCount + edges++;
  }
  const facePoint = pointCount + edges;
  const total = facePoint + faceCount;
  const out = new Float64Array(total * 3);
  for (let f = 0; f < faceCount; f++) {
    const n = starts[f + 1]! - starts[f]!;
    const o = (facePoint + f) * 3;
    for (let h = starts[f]!; h < starts[f + 1]!; h++) {
      const p = corners[h]! * 3;
      for (let k = 0; k < 3; k++) out[o + k]! += points[p + k]! / n;
    }
  }
  const nextOf = (h: number) => (h + 1 === starts[faceOf[h]! + 1] ? starts[faceOf[h]!]! : h + 1);
  const prevOf = (h: number) => (h === starts[faceOf[h]!] ? starts[faceOf[h]! + 1]! - 1 : h - 1);
  const line = (h: number) => twin[h]! < 0 || (mesh.marks[h]! & SHARP) !== 0;
  for (let h = 0; h < cornerCount; h++) {
    const t = twin[h]!;
    if (t >= 0 && t < h) continue;
    const o = edgeId[h]! * 3;
    const [a, b] = [corners[h]! * 3, corners[nextOf(h)]! * 3];
    const soft = smoothly && !line(h);
    const f = (facePoint + faceOf[h]!) * 3;
    const g = soft ? (facePoint + faceOf[t]!) * 3 : 0;
    for (let k = 0; k < 3; k++) {
      const middle = points[a + k]! + points[b + k]!;
      out[o + k] = soft ? (middle + out[f + k]! + out[g + k]!) / 4 : middle / 2;
    }
  }
  if (!smoothly) out.set(points, 0);
  else {
    for (let p = 0; p < pointCount; p++) {
      const fan = mesh.around(p);
      const o = p * 3;
      const ends = lineEnds(mesh, fan, line);
      const n = fan.length;
      for (let k = 0; k < 3; k++) {
        const v = points[o + k]!;
        if (ends.length > 2) out[o + k] = v;
        else if (ends.length === 2) {
          out[o + k] = (6 * v + points[ends[0]! * 3 + k]! + points[ends[1]! * 3 + k]!) / 8;
        } else {
          let [q, r] = [0, 0];
          for (const h of fan) {
            q += out[(facePoint + faceOf[h]!) * 3 + k]!;
            r += (v + points[corners[nextOf(h)]! * 3 + k]!) / 2;
          }
          out[o + k] = (q / n + (2 * r) / n + (n - 3) * v) / n;
        }
      }
    }
  }

  // The quad of corner `h`: old point, middle of its edge, middle of the face, middle of the edge before.
  const count = cornerCount * 4;
  const next = {
    points: out,
    starts: Uint32Array.from({ length: cornerCount + 1 }, (_, i) => i * 4),
    corners: new Uint32Array(count),
    twin: new Int32Array(count),
    faceOf: Uint32Array.from({ length: count }, (_, i) => i >> 2),
    fan: new Uint32Array(total),
    uv: mesh.uv ? new Float32Array(count * 2) : null,
    marks: new Uint8Array(count),
    material: new Uint16Array(cornerCount),
    smooth: new Uint8Array(cornerCount),
  };
  const uvMiddle = mesh.uv ? new Float64Array(faceCount * 2) : null;
  if (mesh.uv && uvMiddle) {
    for (let h = 0; h < cornerCount; h++) {
      const f = faceOf[h]!;
      const n = starts[f + 1]! - starts[f]!;
      uvMiddle[f * 2]! += mesh.uv[h * 2]! / n;
      uvMiddle[f * 2 + 1]! += mesh.uv[h * 2 + 1]! / n;
    }
  }
  for (let h = 0; h < cornerCount; h++) {
    const f = faceOf[h]!;
    const [n, p] = [nextOf(h), prevOf(h)];
    const [t, s] = [twin[h]!, twin[p]!];
    const q = h * 4;
    next.corners[q] = corners[h]!;
    next.corners[q + 1] = edgeId[h]!;
    next.corners[q + 2] = facePoint + f;
    next.corners[q + 3] = edgeId[p]!;
    next.twin[q] = t < 0 ? -1 : nextOf(t) * 4 + 3;
    next.twin[q + 1] = n * 4 + 2;
    next.twin[q + 2] = p * 4 + 1;
    next.twin[q + 3] = s < 0 ? -1 : s * 4;
    next.marks[q] = mesh.marks[h]!;
    next.marks[q + 3] = mesh.marks[p]!;
    next.material[h] = mesh.material[f]!;
    next.smooth[h] = smoothly ? 1 : mesh.smooth[f]!;
    // Open fans start at their border.
    if (h === mesh.fan[corners[h]!]) next.fan[corners[h]!] = q;
    // At the middle of a border edge the fan starts with the half that leaves along the border.
    if (t < 0) next.fan[edgeId[h]!] = n * 4 + 3;
    else if (t > h) next.fan[edgeId[h]!] = q + 1;
    if (h === starts[f]) next.fan[facePoint + f] = q + 2;
    if (next.uv && mesh.uv && uvMiddle) {
      const uv = mesh.uv;
      for (const c of [0, 1]) {
        const [a, b, d] = [uv[h * 2 + c]!, uv[n * 2 + c]!, uv[p * 2 + c]!];
        next.uv[q * 2 + c] = a;
        next.uv[q * 2 + 2 + c] = (a + b) / 2;
        next.uv[q * 2 + 4 + c] = uvMiddle[f * 2 + c]!;
        next.uv[q * 2 + 6 + c] = (a + d) / 2;
      }
    }
  }
  return new Mesh(next);
}

/** Other ends of the lines that meet in a point. */
function lineEnds(mesh: Mesh, fan: readonly number[], line: (h: number) => boolean): number[] {
  const out: number[] = [];
  for (const h of fan) {
    if (line(h)) out.push(mesh.to(h));
    // The last edge of an open fan only shows as the one before.
    const back = mesh.prev(h);
    if (mesh.twin[back]! < 0) out.push(mesh.from(back));
  }
  return out;
}

/**
 * Puts every point where endless refining would bring it, so that few levels already lie on the true
 * surface (Halstead, Kass, DeRose 1993).
 */
function toLimit(mesh: Mesh): Mesh {
  const line = (h: number) => mesh.twin[h]! < 0 || (mesh.marks[h]! & SHARP) !== 0;
  const out = new Float64Array(mesh.points.length);
  for (let p = 0; p < mesh.pointCount; p++) {
    const fan = mesh.around(p);
    const v = mesh.point(p);
    const ends = lineEnds(mesh, fan, line);
    const n = fan.length;
    for (let k = 0; k < 3; k++) {
      let to = v[k]!;
      if (ends.length === 2) {
        to = (4 * to + mesh.points[ends[0]! * 3 + k]! + mesh.points[ends[1]! * 3 + k]!) / 6;
      } else if (ends.length < 2 && n >= 3) {
        let sum = n * n * to;
        for (const h of fan) {
          sum += 4 * mesh.points[mesh.to(h) * 3 + k]!;
          sum += mesh.points[mesh.to(mesh.next(h)) * 3 + k]!;
        }
        to = sum / (n * (n + 5));
      }
      out[p * 3 + k] = to;
    }
  }
  return mesh.withPoints(out);
}
