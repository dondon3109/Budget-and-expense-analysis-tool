import * as THREE from "three";

import type { SdfMesh } from "./sdfMesh";

// The small mesh tools the grown pig's clothes and face are made with: a swept ribbon with an
// elliptical cross-section, and a sheet cut out of a body's surface with a clean edge.

/** A point of a ribbon: where it is, which way it faces, and how wide and thick it is there. */
export interface Stitch {
  at: THREE.Vector3;
  normal: THREE.Vector3;
  wide: number;
  thick: number;
}

/**
 * A soft strip swept through `path`, its cross-section an ellipse `wide` half across (square to the
 * path and to `normal`) and `thick` half deep (along `normal`). Open ends are closed; a `closed`
 * ribbon joins its last point to its first. Lids, brows, piping, and the sash are all this.
 */
export function ribbon(path: readonly Stitch[], closed = false, radial = 12) {
  const count = path.length;
  const rings = closed ? count + 1 : count;
  const columns = radial + 1;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const tangent = new THREE.Vector3();
  const out = new THREE.Vector3();
  const across = new THREE.Vector3();
  const p = new THREE.Vector3();
  const tangentAt = (i: number) => {
    const before = path[closed ? (i - 1 + count) % count : Math.max(i - 1, 0)]!;
    const after = path[closed ? (i + 1) % count : Math.min(i + 1, count - 1)]!;
    return tangent.copy(after.at).sub(before.at).normalize();
  };
  for (let r = 0; r < rings; r += 1) {
    const i = r % count;
    const { at, normal, wide, thick } = path[i]!;
    tangentAt(i);
    out.copy(normal).addScaledVector(tangent, -normal.dot(tangent)).normalize();
    across.crossVectors(tangent, out);
    for (let c = 0; c <= radial; c += 1) {
      const a = (c / radial) * Math.PI * 2;
      p.copy(at)
        .addScaledVector(across, Math.cos(a) * wide)
        .addScaledVector(out, Math.sin(a) * thick);
      positions.push(p.x, p.y, p.z);
      p.set(0, 0, 0)
        .addScaledVector(across, Math.cos(a) / Math.max(wide, 1e-4))
        .addScaledVector(out, Math.sin(a) / Math.max(thick, 1e-4))
        .normalize();
      normals.push(p.x, p.y, p.z);
    }
  }
  for (let r = 0; r < rings - 1; r += 1)
    for (let c = 0; c < radial; c += 1) {
      const a = r * columns + c;
      const b = a + columns;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  if (!closed)
    for (const [ring, end] of [
      [0, -1],
      [rings - 1, 1],
    ] as const) {
      const { at, wide, thick } = path[ring]!;
      tangentAt(ring).multiplyScalar(end);
      const center = positions.length / 3;
      p.copy(at).addScaledVector(tangent, Math.min(wide, thick) * 0.7);
      positions.push(p.x, p.y, p.z);
      normals.push(tangent.x, tangent.y, tangent.z);
      for (let c = 0; c < radial; c += 1) {
        const a = ring * columns + c;
        if (end > 0) indices.push(a + 1, a, center);
        else indices.push(a, a + 1, center);
      }
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * The part of `mesh`'s surface where `region` is negative, standing `lift` off it, its triangles cut
 * along the edge so it is crisp however coarse the mesh. Returns the sheet and its edge loops (at
 * the sheet's height), for piping.
 */
export function cutSheet(
  mesh: SdfMesh,
  region: (x: number, y: number, z: number) => number,
  lift: number,
) {
  const { positions, normals, indices } = mesh;
  const count = positions.length / 3;
  const value = new Float32Array(count);
  for (let v = 0; v < count; v += 1)
    value[v] = region(positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!);
  const outPositions: number[] = [];
  const outNormals: number[] = [];
  const copies = new Int32Array(count).fill(-1);
  const cuts = new Map<number, number>();
  const add = (a: number, b: number, t: number) => {
    const id = outPositions.length / 3;
    const n = [0, 1, 2].map((c) => normals[a * 3 + c]! * (1 - t) + normals[b * 3 + c]! * t);
    const length = Math.hypot(...n) || 1;
    for (let c = 0; c < 3; c += 1) {
      outPositions.push(positions[a * 3 + c]! * (1 - t) + positions[b * 3 + c]! * t);
      outNormals.push(n[c]! / length);
    }
    return id;
  };
  const keep = (v: number) => {
    if (copies[v]! < 0) copies[v] = add(v, v, 0);
    return copies[v]!;
  };
  const cut = (i: number, j: number) => {
    const [a, b] = i < j ? [i, j] : [j, i];
    const key = a * count + b;
    let id = cuts.get(key);
    if (id === undefined) {
      id = add(a, b, value[a]! / (value[a]! - value[b]!));
      cuts.set(key, id);
    }
    return id;
  };
  const out: number[] = [];
  // The edge, as each cut vertex's next one round its loop.
  const next = new Map<number, number>();
  const polygon: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    polygon.length = 0;
    let leave = -1;
    let enter = -1;
    for (let e = 0; e < 3; e += 1) {
      const i = indices[t + e]!;
      const j = indices[t + ((e + 1) % 3)]!;
      const inside = value[i]! < 0;
      if (inside) polygon.push(keep(i));
      if (inside !== value[j]! < 0) {
        const id = cut(i, j);
        polygon.push(id);
        if (inside) leave = id;
        else enter = id;
      }
    }
    for (let k = 2; k < polygon.length; k += 1) out.push(polygon[0]!, polygon[k - 1]!, polygon[k]!);
    if (leave >= 0 && enter >= 0) next.set(leave, enter);
  }
  const loops: number[][] = [];
  const seen = new Set<number>();
  for (const start of next.keys()) {
    const loop: number[] = [];
    for (let v: number | undefined = start; v !== undefined && !seen.has(v); v = next.get(v)) {
      seen.add(v);
      loop.push(v);
    }
    if (loop.length > 12) loops.push(loop);
  }
  // The grid leaves small steps along the edge: each loop is smoothed, taking the sheet with it.
  for (const loop of loops)
    for (let pass = 0; pass < 24; pass += 1) {
      const before = loop.map((v) => outPositions.slice(v * 3, v * 3 + 3));
      loop.forEach((v, i) => {
        const a = before[(i - 1 + loop.length) % loop.length]!;
        const b = before[(i + 1) % loop.length]!;
        for (let c = 0; c < 3; c += 1)
          outPositions[v * 3 + c] = (a[c]! + 2 * before[i]![c]! + b[c]!) / 4;
      });
    }
  for (let p = 0; p < outPositions.length; p += 1) outPositions[p]! += outNormals[p]! * lift;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(outPositions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(outNormals, 3));
  geometry.setIndex(out);
  return {
    geometry,
    loops: loops.map((loop) =>
      loop.map((v) => ({
        at: new THREE.Vector3().fromArray(outPositions, v * 3),
        normal: new THREE.Vector3().fromArray(outNormals, v * 3),
      })),
    ),
  };
}
