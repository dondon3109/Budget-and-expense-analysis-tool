import * as THREE from "three";

// The skin round a raised arm's shoulder, relit. Skinning blends the bones' turns, so the band of
// skin between a raised arm and the body (the armpit) is stretched across the gap, and its normals,
// each turned by the blend at its own vertex, no longer match the surface they light: the band
// shades in fine light and dark streaks. While an arm is raised, `update` finds how each vertex in
// that band is actually turned (its faces' normal on the posed mesh against the same at rest) and
// turns its normal by the difference, so the skin shades as the smooth surface it has become. An
// arm at rest is left exactly as it was.

/** Below this turn (radians) an arm counts as resting, and its shoulder keeps the rest normals. */
const RAISED = 0.05;
// Passes of averaging over neighbors for the face normals: one ring of faces follows the mesh's
// fine bumps, which would show as a crackle on the relit skin.
const SMOOTH = 3;
// The arm's share (with its forearm's) of the vertices relit: past these the skin barely stretches.
const BAND = [0.03, 0.97] as const;
// The correction fades in from the body's side of the band and out toward the arm's, so the relit
// skin meets the skin either side of it without a seam. It is whole only near the arm, where the
// web is: relit further down the side, the belly showed the fold where its stretch begins.
const FADE_IN = 0.45;
const FADE_OUT = 0.9;

interface Band {
  /** The arm bone, whose turn says whether the band needs relighting. */
  arm: THREE.Bone;
  /** The vertices relit: those the arm (with its forearm) holds only partly. */
  vertices: Uint32Array;
  /** Each mesh vertex's place in `vertices`, or -1. */
  slot: Int32Array;
  /** Every vertex of a face touching the band, posed each frame. */
  posed: Uint32Array;
  /** The faces touching the band. */
  faces: Uint32Array;
  /** Each band vertex's neighbors in the band (by slot): `around[aroundAt[s]..aroundAt[s+1]]`. */
  around: Uint32Array;
  aroundAt: Uint32Array;
  /** How much of the correction each band vertex takes: none at the band's edges. */
  fade: Float32Array;
  /** The band's face normals at rest, and scratch for the same posed, three per vertex. */
  rest: Float32Array;
  now: Float32Array;
  next: Float32Array;
  /** The span of the normal buffer the band covers, for a partial upload. */
  from: number;
  count: number;
  relit: boolean;
}

/** Scales each three-vector in `v` to unit length. */
function normalize(v: Float32Array) {
  for (let s = 0; s < v.length; s += 3) {
    const l = Math.sqrt(v[s]! * v[s]! + v[s + 1]! * v[s + 1]! + v[s + 2]! * v[s + 2]!) || 1;
    v[s] = v[s]! / l;
    v[s + 1] = v[s + 1]! / l;
    v[s + 2] = v[s + 2]! / l;
  }
}

/**
 * The faces' normal at each band vertex (by `slot`), from `positions`, into `out`, averaged with
 * its neighbors' `SMOOTH` times. `next` is scratch the same size.
 */
function faceNormals(
  positions: Float32Array,
  index: Uint32Array,
  band: Band,
  out: Float32Array,
  next: Float32Array,
) {
  const { faces, slot, around, aroundAt } = band;
  out.fill(0);
  for (let i = 0; i < faces.length; i += 1) {
    const f = faces[i]! * 3;
    const a = index[f]! * 3;
    const b = index[f + 1]! * 3;
    const c = index[f + 2]! * 3;
    const ux = positions[b]! - positions[a]!;
    const uy = positions[b + 1]! - positions[a + 1]!;
    const uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!;
    const vy = positions[c + 1]! - positions[a + 1]!;
    const vz = positions[c + 2]! - positions[a + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (let k = 0; k < 3; k += 1) {
      const s = slot[index[f + k]!]! * 3;
      if (s < 0) continue;
      out[s] = out[s]! + nx;
      out[s + 1] = out[s + 1]! + ny;
      out[s + 2] = out[s + 2]! + nz;
    }
  }
  normalize(out);
  for (let pass = 0; pass < SMOOTH; pass += 1) {
    for (let s = 0; s < aroundAt.length - 1; s += 1) {
      let x = out[s * 3]!;
      let y = out[s * 3 + 1]!;
      let z = out[s * 3 + 2]!;
      for (let i = aroundAt[s]!; i < aroundAt[s + 1]!; i += 1) {
        const o = around[i]! * 3;
        x += out[o]!;
        y += out[o + 1]!;
        z += out[o + 2]!;
      }
      next[s * 3] = x;
      next[s * 3 + 1] = y;
      next[s * 3 + 2] = z;
    }
    normalize(next);
    out.set(next);
  }
}

/**
 * Relights the armpits of `skin`. `arms` names each arm's bone indices (the upper arm first, then
 * the forearm, then a half shoulder
 * bone if it has one, which counts as half the arm). Call `update` once a frame after posing and updating the world matrices, before
 * rendering.
 */
export function foldNormals(skin: THREE.SkinnedMesh, arms: readonly (readonly number[])[]) {
  const geometry = skin.geometry;
  const normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const normals = normal.array as Float32Array;
  const positions = geometry.getAttribute("position").array as Float32Array;
  const skinIndex = geometry.getAttribute("skinIndex").array as Uint16Array;
  const skinWeight = geometry.getAttribute("skinWeight").array as Float32Array;
  const index = geometry.getIndex()!.array as Uint32Array;
  const restNormals = normals.slice();
  const count = positions.length / 3;
  const { smoothstep } = THREE.MathUtils;

  const bands: Band[] = arms.map((bones) => {
    const share = new Float32Array(count);
    for (let v = 0; v < count; v += 1)
      for (let k = 0; k < 4; k += 1) {
        const bone = skinIndex[v * 4 + k]!;
        const part = bone === bones[2] ? 0.5 : Number(bones.includes(bone));
        share[v] = share[v]! + part * skinWeight[v * 4 + k]!;
      }
    const inBand = (v: number) => share[v]! > BAND[0] && share[v]! < BAND[1];
    const vertices: number[] = [];
    const slot = new Int32Array(count).fill(-1);
    for (let v = 0; v < count; v += 1)
      if (inBand(v)) {
        slot[v] = vertices.length;
        vertices.push(v);
      }
    const faces: number[] = [];
    const posed = new Set<number>();
    const neighbors = vertices.map(() => new Set<number>());
    for (let f = 0; f < index.length / 3; f += 1) {
      const corners = [index[f * 3]!, index[f * 3 + 1]!, index[f * 3 + 2]!];
      if (!corners.some(inBand)) continue;
      faces.push(f);
      corners.forEach((c, k) => {
        posed.add(c);
        const a = slot[c]!;
        const b = slot[corners[(k + 1) % 3]!]!;
        if (a < 0 || b < 0) return;
        neighbors[a]!.add(b);
        neighbors[b]!.add(a);
      });
    }
    const aroundAt = new Uint32Array(vertices.length + 1);
    neighbors.forEach((set, s) => (aroundAt[s + 1] = aroundAt[s]! + set.size));
    const band: Band = {
      arm: skin.skeleton.bones[bones[0]!]!,
      vertices: Uint32Array.from(vertices),
      slot,
      posed: Uint32Array.from(posed),
      faces: Uint32Array.from(faces),
      around: Uint32Array.from(neighbors.flatMap((set) => [...set])),
      aroundAt,
      fade: Float32Array.from(
        vertices,
        (v) =>
          smoothstep(share[v]!, BAND[0], FADE_IN) * (1 - smoothstep(share[v]!, FADE_OUT, BAND[1])),
      ),
      rest: new Float32Array(vertices.length * 3),
      now: new Float32Array(vertices.length * 3),
      next: new Float32Array(vertices.length * 3),
      from: vertices[0] ?? 0,
      count: vertices.length ? vertices[vertices.length - 1]! - vertices[0]! + 1 : 0,
      relit: false,
    };
    faceNormals(positions, index, band, band.rest, band.next);
    return band;
  });

  // Scratch: each bone's skinning matrix, the posed positions (only the bands' vertices filled),
  // and each band vertex's blended skinning matrix (the upper 3x3, for its normal).
  const bones = skin.skeleton.bones;
  const boneMatrices = new Float32Array(bones.length * 16);
  const posedPositions = new Float32Array(count * 3);
  const blend = new Float32Array(count * 9);
  const skinning = new Float64Array(16);
  const m = new THREE.Matrix4();
  const rotation = new THREE.Matrix3();
  const n = new THREE.Vector3();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const identity = new THREE.Quaternion();

  const update = () => {
    const raised = bands.filter((band) => {
      if (!band.count) return false;
      const angle = 2 * Math.acos(Math.min(Math.abs(band.arm.quaternion.w), 1));
      return angle >= RAISED || band.relit;
    });
    if (!raised.length) return;
    bones.forEach((bone, b) => {
      m.multiplyMatrices(bone.matrixWorld, skin.skeleton.boneInverses[b]!);
      m.premultiply(skin.bindMatrixInverse).multiply(skin.bindMatrix);
      boneMatrices.set(m.elements, b * 16);
    });
    normal.clearUpdateRanges();
    for (const band of raised) {
      const angle = 2 * Math.acos(Math.min(Math.abs(band.arm.quaternion.w), 1));
      normal.addUpdateRange(band.from * 3, band.count * 3);
      if (angle < RAISED) {
        // Back at rest: put the rest normals back once.
        for (const v of band.vertices)
          for (let k = 0; k < 3; k += 1) normals[v * 3 + k] = restNormals[v * 3 + k]!;
        band.relit = false;
        continue;
      }
      for (const v of band.posed) {
        // The vertex's blended skinning matrix (column-major), applied to its rest position.
        const e = skinning;
        e.fill(0);
        for (let k = 0; k < 4; k += 1) {
          const w = skinWeight[v * 4 + k]!;
          if (w === 0) continue;
          const at = skinIndex[v * 4 + k]! * 16;
          for (let i = 0; i < 16; i += 1) e[i] = e[i]! + boneMatrices[at + i]! * w;
        }
        const x = positions[v * 3]!;
        const y = positions[v * 3 + 1]!;
        const z = positions[v * 3 + 2]!;
        posedPositions[v * 3] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
        posedPositions[v * 3 + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
        posedPositions[v * 3 + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
        if (band.slot[v]! < 0) continue;
        for (let i = 0; i < 3; i += 1)
          for (let j = 0; j < 3; j += 1) blend[v * 9 + i * 3 + j] = e[i * 4 + j]!;
      }
      faceNormals(posedPositions, index, band, band.now, band.next);
      band.vertices.forEach((v, s) => {
        rotation.fromArray(blend, v * 9);
        // How skinning turns this vertex's normal, against how its faces actually turned: the
        // difference is the turn the blend got wrong.
        from
          .fromArray(band.rest, s * 3)
          .applyMatrix3(rotation)
          .normalize();
        to.fromArray(band.now, s * 3);
        turn.setFromUnitVectors(from, to).slerp(identity, 1 - band.fade[s]!);
        n.fromArray(restNormals, v * 3)
          .applyMatrix3(rotation)
          .applyQuaternion(turn);
        // Back to rest space, where the shader's skinning turns it into place again.
        n.applyMatrix3(rotation.invert()).normalize();
        normals[v * 3] = n.x;
        normals[v * 3 + 1] = n.y;
        normals[v * 3 + 2] = n.z;
      });
      band.relit = true;
    }
    normal.needsUpdate = true;
  };
  return { update };
}
