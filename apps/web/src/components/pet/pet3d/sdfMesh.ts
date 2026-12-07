// Turns a signed distance field (negative inside) into one smooth, closed triangle mesh. This is
// how the 3D pet is modeled: its parts are blended into each other like soft clay (see
// pigShape.ts), which separate primitive meshes cannot do without visible seams.

export type Sdf = (x: number, y: number, z: number) => number;

export interface SdfMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

// Cells are evaluated in blocks; a block whose center is far from the surface is skipped whole.
const BLOCK = 4;

/**
 * Meshes `sdf` inside the box `min`..`max` on a grid of `cell` spacing, with naive surface nets:
 * one vertex per cell the surface crosses (at the average of its edge crossings), joined into
 * quads across every crossed grid edge. The field must be a distance bound (it may underestimate,
 * never overestimate by much) for the block skipping.
 */
export function meshSdf(
  sdf: Sdf,
  min: readonly [number, number, number],
  max: readonly [number, number, number],
  cell: number,
): SdfMesh {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const point = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz);

  // Blocks near the surface are evaluated point by point; far ones are filled with their center's
  // value, which has the right sign everywhere in them.
  const reach = Math.sqrt(3) * (BLOCK / 2) * cell * 1.25 + cell * 0.5;
  const near: number[] = [];
  for (let k0 = 0; k0 < nz - 1; k0 += BLOCK)
    for (let j0 = 0; j0 < ny - 1; j0 += BLOCK)
      for (let i0 = 0; i0 < nx - 1; i0 += BLOCK) {
        const i1 = Math.min(i0 + BLOCK, nx - 1);
        const j1 = Math.min(j0 + BLOCK, ny - 1);
        const k1 = Math.min(k0 + BLOCK, nz - 1);
        const d = sdf(
          min[0] + ((i0 + i1) / 2) * cell,
          min[1] + ((j0 + j1) / 2) * cell,
          min[2] + ((k0 + k1) / 2) * cell,
        );
        if (Math.abs(d) < reach) {
          near.push(i0, j0, k0);
          continue;
        }
        for (let k = k0; k <= k1; k += 1)
          for (let j = j0; j <= j1; j += 1)
            for (let i = i0; i <= i1; i += 1) field[point(i, j, k)] = d;
      }
  for (let b = 0; b < near.length; b += 3) {
    const [i0, j0, k0] = [near[b]!, near[b + 1]!, near[b + 2]!];
    for (let k = k0; k <= Math.min(k0 + BLOCK, nz - 1); k += 1)
      for (let j = j0; j <= Math.min(j0 + BLOCK, ny - 1); j += 1)
        for (let i = i0; i <= Math.min(i0 + BLOCK, nx - 1); i += 1)
          field[point(i, j, k)] = sdf(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
  }

  // One vertex per crossed cell, at the average of its edge crossings.
  const cellIndex = (i: number, j: number, k: number) => i + (nx - 1) * (j + (ny - 1) * k);
  const vertexOf = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const corners = new Float32Array(8);
  const verts: number[] = [];
  const crossed: number[] = [];
  for (let b = 0; b < near.length; b += 3) {
    const [i0, j0, k0] = [near[b]!, near[b + 1]!, near[b + 2]!];
    for (let k = k0; k < Math.min(k0 + BLOCK, nz - 1); k += 1)
      for (let j = j0; j < Math.min(j0 + BLOCK, ny - 1); j += 1)
        for (let i = i0; i < Math.min(i0 + BLOCK, nx - 1); i += 1) {
          let mask = 0;
          for (let c = 0; c < 8; c += 1) {
            const v = field[point(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]!;
            corners[c] = v;
            if (v < 0) mask |= 1 << c;
          }
          if (mask === 0 || mask === 255) continue;
          let sx = 0;
          let sy = 0;
          let sz = 0;
          let count = 0;
          for (const [a, e] of EDGES) {
            const va = corners[a]!;
            const vb = corners[e]!;
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            sx += (a & 1) + ((e & 1) - (a & 1)) * t;
            sy += ((a >> 1) & 1) + (((e >> 1) & 1) - ((a >> 1) & 1)) * t;
            sz += ((a >> 2) & 1) + (((e >> 2) & 1) - ((a >> 2) & 1)) * t;
            count += 1;
          }
          vertexOf[cellIndex(i, j, k)] = verts.length / 3;
          verts.push(
            min[0] + (i + sx / count) * cell,
            min[1] + (j + sy / count) * cell,
            min[2] + (k + sz / count) * cell,
          );
          crossed.push(i, j, k);
        }
  }

  // A quad across every crossed grid edge, joining the four cells around it, wound so it faces out.
  const indices: number[] = [];
  const at = new Int32Array(3);
  for (let c = 0; c < crossed.length; c += 3) {
    const i = crossed[c]!;
    const j = crossed[c + 1]!;
    const k = crossed[c + 2]!;
    const inside = field[point(i, j, k)]! < 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const end = point(
        i + (axis === 0 ? 1 : 0),
        j + (axis === 1 ? 1 : 0),
        k + (axis === 2 ? 1 : 0),
      );
      if (inside === field[end]! < 0) continue;
      // The two other axes, in the order whose cross product is `axis`.
      const u = (axis + 1) % 3;
      const v = (axis + 2) % 3;
      at.set([i, j, k]);
      if (at[u] === 0 || at[v] === 0) continue;
      const quad: number[] = [];
      for (const [du, dv] of QUAD) {
        at.set([i, j, k]);
        at[u] = at[u]! - du;
        at[v] = at[v]! - dv;
        quad.push(vertexOf[cellIndex(at[0]!, at[1]!, at[2]!)]!);
      }
      if (quad.includes(-1)) continue;
      const [a, b, c2, d] = quad as [number, number, number, number];
      if (inside) indices.push(a, b, c2, a, c2, d);
      else indices.push(a, c2, b, a, d, c2);
    }
  }

  // Each vertex's normal is the field's gradient there (tetrahedral differences, four samples), so
  // the shading is as smooth as the field itself rather than the grid's facets.
  const positions = new Float32Array(verts);
  const normals = new Float32Array(verts.length);
  const h = cell * 0.25;
  for (let p = 0; p < positions.length; p += 3) {
    const x = positions[p]!;
    const y = positions[p + 1]!;
    const z = positions[p + 2]!;
    const a = sdf(x + h, y - h, z - h);
    const b = sdf(x - h, y - h, z + h);
    const c = sdf(x - h, y + h, z - h);
    const d = sdf(x + h, y + h, z + h);
    const nx = a - b - c + d;
    const ny = -a - b + c + d;
    const nz = -a + b - c + d;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    normals[p] = nx / length;
    normals[p + 1] = ny / length;
    normals[p + 2] = nz / length;
  }
  return { positions, normals, indices: new Uint32Array(indices) };
}

/** Meshes `sdf` inside the bounding sphere `bound`, with two cells to spare. */
export function meshSdfAround(
  sdf: Sdf,
  { center: [x, y, z], reach }: { center: readonly [number, number, number]; reach: number },
  cell: number,
) {
  const r = reach + 2 * cell;
  return meshSdf(sdf, [x - r, y - r, z - r], [x + r, y + r, z + r], cell);
}

/** `meshes` as one mesh (their vertices in order), and which of them each vertex came from. */
export function joinMeshes(meshes: readonly SdfMesh[]) {
  const sum = (part: (m: SdfMesh) => { length: number }) =>
    meshes.reduce((n, m) => n + part(m).length, 0);
  const positions = new Float32Array(sum((m) => m.positions));
  const normals = new Float32Array(positions.length);
  const indices = new Uint32Array(sum((m) => m.indices));
  const piece = new Uint8Array(positions.length / 3);
  let vertex = 0;
  let index = 0;
  meshes.forEach((m, i) => {
    positions.set(m.positions, vertex * 3);
    normals.set(m.normals, vertex * 3);
    for (let k = 0; k < m.indices.length; k += 1) indices[index + k] = m.indices[k]! + vertex;
    piece.fill(i, vertex, vertex + m.positions.length / 3);
    vertex += m.positions.length / 3;
    index += m.indices.length;
  });
  return { mesh: { positions, normals, indices }, piece };
}

/** Each vertex's neighbors in one flat array: those of vertex `v` are `list[start[v]..start[v + 1]]`. */
export interface MeshNeighbors {
  start: Uint32Array;
  list: Uint32Array;
}

export function meshNeighbors(indices: Uint32Array, count: number): MeshNeighbors {
  // An edge shared by two triangles is listed twice, which weights every neighbor the same.
  const start = new Uint32Array(count + 1);
  for (const v of indices) start[v + 1]! += 2;
  for (let v = 0; v < count; v += 1) start[v + 1]! += start[v]!;
  const list = new Uint32Array(start[count]!);
  const fill = start.slice(0, count);
  for (let t = 0; t < indices.length; t += 3)
    for (let e = 0; e < 3; e += 1) {
      const a = indices[t + e]!;
      const b = indices[t + ((e + 1) % 3)]!;
      list[fill[a]!++] = b;
      list[fill[b]!++] = a;
    }
  return { start, list };
}

/** Moves each vertex's `size` values `weight` of the way toward its neighbors' average, in place. */
export function blurAttribute(
  values: Float32Array,
  size: number,
  { start, list }: MeshNeighbors,
  weight: number,
) {
  const average = new Float32Array(values.length);
  for (let v = 0; v < start.length - 1; v += 1) {
    const first = start[v]!;
    const last = start[v + 1]!;
    const share = 1 / (last - first || 1);
    for (let c = 0; c < size; c += 1) {
      let sum = 0;
      for (let n = first; n < last; n += 1) sum += values[list[n]! * size + c]!;
      average[v * size + c] = sum * share;
    }
  }
  for (let p = 0; p < values.length; p += 1)
    values[p] = values[p]! + weight * (average[p]! - values[p]!);
}

/**
 * Evens out a mesh in place. `passes` rounds of Taubin smoothing (a shrinking step, then a slightly
 * larger inflating one, so the shape keeps its size) take out the grid's small stair steps. Each
 * normal is then averaged with its neighbors' `normalPasses` times, so the creases where blended
 * parts meet (limb segments, ear petals, hoof rims) shade as one soft curve instead of a facet line.
 */
export function relaxMesh(
  mesh: SdfMesh,
  neighbors: MeshNeighbors,
  passes: number,
  normalPasses: number,
) {
  const { positions, normals } = mesh;
  for (let pass = 0; pass < passes; pass += 1) {
    blurAttribute(positions, 3, neighbors, 0.5);
    blurAttribute(positions, 3, neighbors, -0.53);
  }
  for (let pass = 0; pass < normalPasses; pass += 1) {
    blurAttribute(normals, 3, neighbors, 0.5);
    for (let p = 0; p < normals.length; p += 3) {
      const length = Math.sqrt(normals[p]! ** 2 + normals[p + 1]! ** 2 + normals[p + 2]! ** 2) || 1;
      normals[p] = normals[p]! / length;
      normals[p + 1] = normals[p + 1]! / length;
      normals[p + 2] = normals[p + 2]! / length;
    }
  }
}

// A cell's corners are numbered by their x, y, z offsets as bits 0, 1, 2; these are its 12 edges.
const EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

// The four cells around a grid edge, as offsets along its two other axes, counterclockwise.
const QUAD: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [0, 1],
  [0, 0],
  [1, 0],
];

/** Smooth union: the two shapes melt into each other over a seam about `k` wide. */
export function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Smooth intersection, the mirror of `smin`. */
export function smax(a: number, b: number, k: number) {
  return -smin(-a, -b, k);
}

/** Smoothstep: 0 at `edge0`, 1 at `edge1`, easing in and out between. */
export const smooth = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
};

/** An ellipsoid centered at the origin with radii `rx`, `ry`, `rz` (a close distance bound). */
export function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  // Plain square roots: Math.hypot is several times slower, and this runs millions of times.
  const ax = x / rx;
  const ay = y / ry;
  const az = z / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  const k1 = Math.sqrt((ax * ax) / (rx * rx) + (ay * ay) / (ry * ry) + (az * az) / (rz * rz));
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

/** A capsule from `a` to `b` whose radius tapers from `r1` to `r2`: limbs, ears, and hooves. */
export function roundCone(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  r1: number,
  r2: number,
) {
  const [bax, bay, baz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (x: number, y: number, z: number) => {
    const [pax, pay, paz] = [x - a[0], y - a[1], z - a[2]];
    const py = pax * bax + pay * bay + paz * baz;
    const pz = py - l2;
    const qx = pax * l2 - bax * py;
    const qy = pay * l2 - bay * py;
    const qz = paz * l2 - baz * py;
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = py * py * l2;
    const z2 = pz * pz * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(pz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(py) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + py * rr) * il2 - r1;
  };
}

// Small vector helpers for modeling the parts.
export type Vec3 = readonly [number, number, number];
export const sub = (a: Vec3, b: Vec3): [number, number, number] => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
};
export const mirror = (side: number, p: Vec3): Vec3 => [p[0] * side, p[1], p[2]];
export const scaled = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];

/** A sphere holding every ball (`points` with their `radii`), so far points skip a part's field. */
export function bound(points: Vec3[], radii: number[]) {
  const lo = [0, 1, 2].map((c) => Math.min(...points.map((p) => p[c]!)));
  const hi = [0, 1, 2].map((c) => Math.max(...points.map((p) => p[c]!)));
  const center: Vec3 = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2];
  const reach = Math.max(...points.map((p, i) => Math.hypot(...sub(p, center)) + radii[i]!));
  return { center, reach };
}

/**
 * A limb's line hugging a body's side: points from `from` to `to` (only their heights and depths
 * are kept), each set out sideways from the middle plane, on `from`'s side, until it is `gap(t)`
 * off the body's surface. Seen from the side the line is exactly the straight run from `from` to
 * `to`, whatever the body's shape; from the front it follows the body's own curve.
 */
export function hugLine(
  body: Sdf,
  from: Vec3,
  to: Vec3,
  steps: number,
  gap: (t: number) => number,
) {
  const side = Math.sign(from[0]) || 1;
  return Array.from({ length: steps + 1 }, (_, i): Vec3 => {
    const t = i / steps;
    const y = from[1] + (to[1] - from[1]) * t;
    const z = from[2] + (to[2] - from[2]) * t;
    const want = gap(t);
    // March out from the middle to the first point past the gap, then halve back onto it.
    let lo = 0;
    let hi = 0;
    while (hi < 4 && body(side * hi, y, z) < want) {
      lo = hi;
      hi += 0.05;
    }
    for (let k = 0; k < 20; k += 1) {
      const mid = (lo + hi) / 2;
      if (body(side * mid, y, z) < want) lo = mid;
      else hi = mid;
    }
    return [side * hi, y, z];
  });
}
