import * as THREE from "three";

// The skin round a raised arm's shoulder, kept soft. Skinning blends the bones' turns linearly, so
// as an arm rises the band of skin it holds only partly (the armpit and the front of the shoulder)
// is stretched across the gap under the arm and pinched into crumples in front of it, and its
// normals, each turned by the blend at its own vertex, shade it in streaks. While an arm is raised,
// `update` relaxes that band the way a stuffed toy's cover settles (a delta mush): it smooths the
// skinned band, then adds back each vertex's own detail from the rest pose in a frame that rides
// the smoothed surface, so the crumples melt into one soft fold while the band keeps its shape. The
// normals are then turned to match the relaxed surface. An arm at rest is left exactly as it was.

/** Below this turn (radians) an arm counts as resting, and its shoulder keeps the rest skin. */
const RAISED = 0.05;
// The arm's share (with its forearm's) of the least moved vertex relaxed: below it the skin barely
// moves. The band reaches up the arm, where the share is whole, to `REACH` (below).
const BAND = 0.002;
// How far the relaxing reaches: passes of averaging each vertex halfway toward its neighbors. They
// run once, when the band is built (see `relaxed`), so they cost nothing per frame.
const PASSES = 96;
// The relaxed band fades in from the body's side by the arm's share, and out up the arm by how far
// along it a vertex sits (0 at the shoulder bone, 1 at the elbow), so it meets the skin either side
// without a seam.
const FADE_IN = 0.15;
const REACH = [0.8, 1.6] as const;
// At rest the arm's inner side nestles into the body, and the surface there keeps faint ripples
// that a raised arm stretches into streaks. As the arm opens, this much of that detail (in shape
// and shading) flattens away on the arm's side of the band (by its share, from `FLATTEN[1]` to
// `FLATTEN[2]`), leaving the body's curve alone.
const FLATTEN = [0.9, 0.3, 0.9] as const;
// How far (radians) an arm turns before the fold under it has opened and its crease shading gone.
const OPEN = 0.8;

interface Band {
  /** The arm bone, whose turn says whether the band needs relaxing. */
  arm: THREE.Bone;
  /**
   * The vertices relaxed: those the arm (with its forearm) holds only partly, and the arm itself
   * near the shoulder.
   */
  vertices: Uint32Array;
  /** Each mesh vertex's place in `vertices`, or -1. */
  slot: Int32Array;
  /** The band with every vertex next to it, skinned each frame. */
  posed: Uint32Array;
  /** The faces touching the band. */
  faces: Uint32Array;
  /** Each band vertex's neighbors (mesh vertices): `around[aroundAt[s]..aroundAt[s+1]]`. */
  around: Uint32Array;
  aroundAt: Uint32Array;
  /** The bones that skin the band or the ring round it. */
  bones: Uint16Array;
  /** Each of `bones`' share of the rest pose (x, y, z, 1 scaled by its weight), relaxed: by bone, then slot. */
  mushed: Float32Array;
  /** How much of the relaxing each band vertex takes: none at the band's edges. */
  fade: Float32Array;
  /** How much of each band vertex's rest detail flattens away once the arm has opened. */
  flatten: Float32Array;
  /** Each band vertex's rest detail, in its frame on the relaxed rest surface. */
  detail: Float32Array;
  /** The band's face normals at rest. */
  restFaces: Float32Array;
  /** The span of the vertex buffers the band covers, for a partial upload. */
  from: number;
  count: number;
  /**
   * The creased vertices on the band and up the arm (where it presses on the body at rest), how
   * much each fades its crease as the arm opens, and their span in the crease buffer.
   */
  creased: Uint32Array;
  creaseFade: Float32Array;
  creaseFrom: number;
  creaseCount: number;
  relaxed: boolean;
}

/**
 * The faces' normal at each band vertex, from `positions` (indexed by mesh vertex), into `out`
 * (by slot), averaged once with its band neighbors'. `next` is scratch the same size.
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
  for (let s = 0; s < aroundAt.length - 1; s += 1) {
    let x = out[s * 3]!;
    let y = out[s * 3 + 1]!;
    let z = out[s * 3 + 2]!;
    for (let i = aroundAt[s]!; i < aroundAt[s + 1]!; i += 1) {
      const o = slot[around[i]!]! * 3;
      if (o < 0) continue;
      x += out[o]!;
      y += out[o + 1]!;
      z += out[o + 2]!;
    }
    next[s * 3] = x;
    next[s * 3 + 1] = y;
    next[s * 3 + 2] = z;
  }
  const averaged = next.subarray(0, out.length);
  normalize(averaged);
  out.set(averaged);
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

/** The band's neighbors as compact indices (by slot, then the ring round the band), for `smooth`. */
interface Neighborhood {
  local: Uint32Array;
  aroundAt: Uint32Array;
  /** Half the inverse of each band vertex's neighbor count, the weight `smooth` gives each. */
  half: Float32Array;
}

/**
 * Smooths a field over the band `PASSES` times, each vertex moving halfway toward its neighbors'
 * average while the ring round the band holds still. The field has `channels` numbers per vertex,
 * laid out compactly (the band by slot, then the ring, as `band.local` indexes them), and starts in
 * both `a` and `b`; returns whichever holds the result.
 */
function smooth(band: Neighborhood, a: Float32Array, b: Float32Array, channels: number) {
  const { local, aroundAt, half } = band;
  let from = a;
  let to = b;
  for (let pass = 0; pass < PASSES; pass += 1) {
    for (let s = 0; s < aroundAt.length - 1; s += 1) {
      const k = half[s]!;
      const end = aroundAt[s + 1]!;
      for (let c = 0; c < channels; c += 1) {
        let sum = 0;
        for (let i = aroundAt[s]!; i < end; i += 1) sum += from[local[i]! * channels + c]!;
        to[s * channels + c] = from[s * channels + c]! * 0.5 + sum * k;
      }
    }
    [from, to] = [to, from];
  }
  return from;
}

/**
 * The relaxed band for the bones' skinning matrices `matrices` (16 numbers each), into `work` by
 * mesh vertex. Relaxing is linear, and skinning is linear in the bones' matrices, so the relaxed
 * skinned band is each bone's matrix applied to that bone's share of the rest pose, relaxed once
 * up front (`band.mushed`), summed: the same as skinning, then relaxing, at a fraction of the cost.
 */
function relaxed(band: Band, matrices: Float32Array, work: Float32Array) {
  const { vertices, bones, mushed } = band;
  const size = vertices.length;
  for (let s = 0; s < size; s += 1) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let j = 0; j < bones.length; j += 1) {
      const e = bones[j]! * 16;
      const c = (j * size + s) * 4;
      const cx = mushed[c]!;
      const cy = mushed[c + 1]!;
      const cz = mushed[c + 2]!;
      const cw = mushed[c + 3]!;
      x +=
        matrices[e]! * cx + matrices[e + 4]! * cy + matrices[e + 8]! * cz + matrices[e + 12]! * cw;
      y +=
        matrices[e + 1]! * cx +
        matrices[e + 5]! * cy +
        matrices[e + 9]! * cz +
        matrices[e + 13]! * cw;
      z +=
        matrices[e + 2]! * cx +
        matrices[e + 6]! * cy +
        matrices[e + 10]! * cz +
        matrices[e + 14]! * cw;
    }
    const v = vertices[s]! * 3;
    work[v] = x;
    work[v + 1] = y;
    work[v + 2] = z;
  }
}

/**
 * Each band vertex's frame on the surface in `work`: its normal (from `normals`, by slot), and a
 * tangent toward its first neighbor. Calls `use` with the slot and the frame's three axes.
 */
function frames(
  work: Float32Array,
  band: Band,
  normals: Float32Array,
  use: (s: number, t: THREE.Vector3, b: THREE.Vector3, n: THREE.Vector3) => void,
) {
  const t = new THREE.Vector3();
  const b = new THREE.Vector3();
  const n = new THREE.Vector3();
  band.vertices.forEach((v, s) => {
    n.fromArray(normals, s * 3);
    const o = band.around[band.aroundAt[s]!]! * 3;
    t.set(
      work[o]! - work[v * 3]!,
      work[o + 1]! - work[v * 3 + 1]!,
      work[o + 2]! - work[v * 3 + 2]!,
    );
    t.addScaledVector(n, -t.dot(n)).normalize();
    b.crossVectors(n, t);
    use(s, t, b, n);
  });
}

/**
 * Keeps the shoulders of `skin` soft as its arms rise. `arms` names each arm's bone indices (the
 * upper arm first, then the forearm). Call `update` once a frame after posing and updating the
 * world matrices, before rendering.
 */
export function shoulderMush(skin: THREE.SkinnedMesh, arms: readonly (readonly number[])[]) {
  const geometry = skin.geometry;
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const positions = position.array as Float32Array;
  const normals = normal.array as Float32Array;
  const skinIndex = geometry.getAttribute("skinIndex").array as Uint16Array;
  const skinWeight = geometry.getAttribute("skinWeight").array as Float32Array;
  const index = geometry.getIndex()!.array as Uint32Array;
  const restPositions = positions.slice();
  const restNormals = normals.slice();
  // The crease shading's strengths (see `CREASE` in pigScene.ts), faded on the band as the arm
  // rises: the fold under the arm opens, and drawn across stretched skin it shows as dark veins.
  const crease = geometry.getAttribute("crease") as THREE.BufferAttribute | undefined;
  const creases = crease?.array as Float32Array | undefined;
  const restCreases = creases?.slice();
  const count = positions.length / 3;
  const { smoothstep } = THREE.MathUtils;
  // Scratch: a whole-mesh position buffer to relax in, and per-slot buffers for the largest band.
  const work = new Float32Array(count * 3);
  let largest = 0;

  const bands: Band[] = arms.map((bones) => {
    const share = new Float32Array(count);
    for (let v = 0; v < count; v += 1)
      for (let k = 0; k < 4; k += 1)
        if (bones.includes(skinIndex[v * 4 + k]!)) share[v] = share[v]! + skinWeight[v * 4 + k]!;
    // How far down the arm (0 at the shoulder bone, 1 at the elbow) each vertex sits at rest.
    const at = (b: number) =>
      new THREE.Vector3().setFromMatrixPosition(skin.skeleton.boneInverses[b]!.clone().invert());
    const shoulder = at(bones[0]!);
    const axis = at(bones[1]!).sub(shoulder);
    axis.divideScalar(axis.lengthSq());
    const along = (v: number) =>
      (restPositions[v * 3]! - shoulder.x) * axis.x +
      (restPositions[v * 3 + 1]! - shoulder.y) * axis.y +
      (restPositions[v * 3 + 2]! - shoulder.z) * axis.z;
    // Up the arm proper (wholly the arm's), the band ends once the vertex is far enough along.
    const armward = (v: number) =>
      smoothstep(along(v), REACH[0], REACH[1]) * smoothstep(share[v]!, 0.9, 1);
    const inBand = (v: number) => share[v]! > BAND && armward(v) < 1;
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
        for (const other of [corners[(k + 1) % 3]!, corners[(k + 2) % 3]!])
          if (slot[c]! >= 0) neighbors[slot[c]!]!.add(other);
      });
    }
    const aroundAt = new Uint32Array(vertices.length + 1);
    neighbors.forEach((set, s) => (aroundAt[s + 1] = aroundAt[s]! + set.size));
    const around = Uint32Array.from(neighbors.flatMap((set) => [...set]));
    const ringAt = new Map<number, number>();
    for (const v of around) if (slot[v]! < 0 && !ringAt.has(v)) ringAt.set(v, ringAt.size);
    const partial: Neighborhood = {
      local: Uint32Array.from(around, (v) =>
        slot[v]! >= 0 ? slot[v]! : vertices.length + ringAt.get(v)!,
      ),
      aroundAt,
      half: Float32Array.from(neighbors, (set) => 0.5 / Math.max(set.size, 1)),
    };
    largest = Math.max(largest, vertices.length);
    // Relax each bone's weighted share of the rest pose once (see `relaxed`).
    const compact = [...vertices, ...ringAt.keys()];
    const skinBones = new Set<number>();
    for (const v of compact)
      for (let k = 0; k < 4; k += 1)
        if (skinWeight[v * 4 + k]! > 0) skinBones.add(skinIndex[v * 4 + k]!);
    const scratch = [0, 1].map(() => new Float32Array(compact.length * 4));
    const mushed = new Float32Array(skinBones.size * vertices.length * 4);
    [...skinBones].forEach((bone, j) => {
      for (const field of scratch) field.fill(0);
      compact.forEach((v, at) => {
        let w = 0;
        for (let k = 0; k < 4; k += 1)
          if (skinIndex[v * 4 + k] === bone) w += skinWeight[v * 4 + k]!;
        for (const field of scratch) {
          field[at * 4] = restPositions[v * 3]! * w;
          field[at * 4 + 1] = restPositions[v * 3 + 1]! * w;
          field[at * 4 + 2] = restPositions[v * 3 + 2]! * w;
          field[at * 4 + 3] = w;
        }
      });
      const result = smooth(partial, scratch[0]!, scratch[1]!, 4);
      mushed.set(result.subarray(0, vertices.length * 4), j * vertices.length * 4);
    });
    const creased: number[] = [];
    if (restCreases)
      for (let v = 0; v < count; v += 1)
        if (share[v]! > BAND && restCreases[v * 3 + 1]! + restCreases[v * 3 + 2]! > 0)
          creased.push(v);
    return {
      arm: skin.skeleton.bones[bones[0]!]!,
      vertices: Uint32Array.from(vertices),
      slot,
      posed: Uint32Array.from(posed),
      faces: Uint32Array.from(faces),
      around,
      aroundAt,
      bones: Uint16Array.from(skinBones),
      mushed,
      fade: Float32Array.from(
        vertices,
        (v) => smoothstep(share[v]!, BAND, FADE_IN) * (1 - armward(v)),
      ),
      detail: new Float32Array(vertices.length * 3),
      restFaces: new Float32Array(vertices.length * 3),
      from: vertices[0] ?? 0,
      count: vertices.length ? vertices[vertices.length - 1]! - vertices[0]! + 1 : 0,
      creased: Uint32Array.from(creased),
      creaseFade: Float32Array.from(creased, (v) => smoothstep(share[v]!, BAND, FADE_IN)),
      flatten: Float32Array.from(
        vertices,
        (v) => FLATTEN[0] * smoothstep(share[v]!, FLATTEN[1], FLATTEN[2]),
      ),
      creaseFrom: creased[0] ?? 0,
      creaseCount: creased.length ? creased[creased.length - 1]! - creased[0]! + 1 : 0,
      relaxed: false,
    };
  });
  const next = new Float32Array(largest * 3);
  const surface = new Float32Array(largest * 3);
  const now = new Float32Array(largest * 3);

  // Each band's rest detail: how far each vertex stands off the relaxed rest surface (every bone's
  // skinning matrix the identity), in its frame.
  const unmoved = new Float32Array(skin.skeleton.bones.length * 16);
  for (let e = 0; e < unmoved.length; e += 16) new THREE.Matrix4().toArray(unmoved, e);
  for (const band of bands) {
    faceNormals(restPositions, index, band, band.restFaces, next);
    work.set(restPositions);
    relaxed(band, unmoved, work);
    faceNormals(work, index, band, surface, next);
    frames(work, band, surface, (s, t, b, n) => {
      const v = band.vertices[s]! * 3;
      const dx = restPositions[v]! - work[v]!;
      const dy = restPositions[v + 1]! - work[v + 1]!;
      const dz = restPositions[v + 2]! - work[v + 2]!;
      band.detail[s * 3] = dx * t.x + dy * t.y + dz * t.z;
      band.detail[s * 3 + 1] = dx * b.x + dy * b.y + dz * b.z;
      band.detail[s * 3 + 2] = dx * n.x + dy * n.y + dz * n.z;
    });
  }

  // Scratch: each bone's skinning matrix, the skinned positions, and each band vertex's blended
  // skinning matrix (12 numbers: the 3x3 by columns, then the shift).
  const bones = skin.skeleton.bones;
  const boneMatrices = new Float32Array(bones.length * 16);
  const posedPositions = new Float32Array(count * 3);
  const blend = new Float32Array(count * 12);
  const skinning = new Float64Array(16);
  const m = new THREE.Matrix4();
  const rotation = new THREE.Matrix3();
  const inverse = new THREE.Matrix3();
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const identity = new THREE.Quaternion();

  const update = () => {
    const turned = (band: Band) => 2 * Math.acos(Math.min(Math.abs(band.arm.quaternion.w), 1));
    const live = bands.filter((band) => band.count && (turned(band) >= RAISED || band.relaxed));
    if (!live.length) return;
    bones.forEach((bone, b) => {
      m.multiplyMatrices(bone.matrixWorld, skin.skeleton.boneInverses[b]!);
      m.premultiply(skin.bindMatrixInverse).multiply(skin.bindMatrix);
      boneMatrices.set(m.elements, b * 16);
    });
    const buffers = [position, normal, ...(crease ? [crease] : [])];
    for (const buffer of buffers) buffer.clearUpdateRanges();
    for (const band of live) {
      position.addUpdateRange(band.from * 3, band.count * 3);
      normal.addUpdateRange(band.from * 3, band.count * 3);
      crease?.addUpdateRange(band.creaseFrom * 3, band.creaseCount * 3);
      // The fold under the arm opens as it rises: its crease shading fades with it.
      const opened = smoothstep(turned(band), RAISED, OPEN);
      band.creased.forEach((v, i) => {
        const open = 1 - band.creaseFade[i]! * opened;
        creases![v * 3 + 1] = restCreases![v * 3 + 1]! * open;
        creases![v * 3 + 2] = restCreases![v * 3 + 2]! * open;
      });
      if (turned(band) < RAISED) {
        // Back at rest: put the rest skin back once.
        for (const v of band.vertices)
          for (let k = 0; k < 3; k += 1) {
            positions[v * 3 + k] = restPositions[v * 3 + k]!;
            normals[v * 3 + k] = restNormals[v * 3 + k]!;
          }
        band.relaxed = false;
        continue;
      }
      // Skin the band and the vertices round it as the GPU will.
      for (const v of band.posed) {
        const e = skinning;
        e.fill(0);
        for (let k = 0; k < 4; k += 1) {
          const w = skinWeight[v * 4 + k]!;
          if (w === 0) continue;
          const at = skinIndex[v * 4 + k]! * 16;
          for (let i = 0; i < 16; i += 1) e[i] = e[i]! + boneMatrices[at + i]! * w;
        }
        const x = restPositions[v * 3]!;
        const y = restPositions[v * 3 + 1]!;
        const z = restPositions[v * 3 + 2]!;
        const o = v * 3;
        posedPositions[o] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
        posedPositions[o + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
        posedPositions[o + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
        work[o] = posedPositions[o]!;
        work[o + 1] = posedPositions[o + 1]!;
        work[o + 2] = posedPositions[o + 2]!;
        if (band.slot[v]! < 0) continue;
        for (let i = 0; i < 3; i += 1) {
          for (let j = 0; j < 3; j += 1) blend[v * 12 + i * 3 + j] = e[i * 4 + j]!;
          blend[v * 12 + 9 + i] = e[12 + i]!;
        }
      }
      // Relax it, then add back each vertex's detail on the relaxed surface, faded in from the
      // band's edges.
      relaxed(band, boneMatrices, work);
      faceNormals(work, index, band, surface, next);
      frames(work, band, surface, (s, t, b, nn) => {
        const v = band.vertices[s]! * 3;
        const keep = 1 - band.flatten[s]! * opened;
        const dt = band.detail[s * 3]! * keep;
        const db = band.detail[s * 3 + 1]! * keep;
        const dn = band.detail[s * 3 + 2]! * keep;
        const f = band.fade[s]!;
        for (let k = 0; k < 3; k += 1) {
          const mush =
            work[v + k]! +
            dt * t.getComponent(k) +
            db * b.getComponent(k) +
            dn * nn.getComponent(k);
          // Stored apart from `work`, which later frames still read.
          next[s * 3 + k] = posedPositions[v + k]! + (mush - posedPositions[v + k]!) * f;
        }
      });
      band.vertices.forEach((v, s) => {
        for (let k = 0; k < 3; k += 1) posedPositions[v * 3 + k] = next[s * 3 + k]!;
      });
      // Light the relaxed skin: turn each rest normal by how its faces turned on the relaxed band
      // against how the blend turns it.
      faceNormals(posedPositions, index, band, now, next);
      band.vertices.forEach((v, s) => {
        rotation.fromArray(blend, v * 12);
        inverse.copy(rotation).invert();
        from
          .fromArray(band.restFaces, s * 3)
          .applyMatrix3(rotation)
          .normalize();
        to.fromArray(now, s * 3);
        turn.setFromUnitVectors(from, to).slerp(identity, 1 - band.fade[s]!);
        n.fromArray(restNormals, v * 3)
          .applyMatrix3(rotation)
          .applyQuaternion(turn);
        n.lerp(to, band.flatten[s]! * opened * band.fade[s]!);
        // Both back to rest space, where the shader's skinning puts them in place again.
        n.applyMatrix3(inverse).normalize();
        normals[v * 3] = n.x;
        normals[v * 3 + 1] = n.y;
        normals[v * 3 + 2] = n.z;
        p.set(
          posedPositions[v * 3]! - blend[v * 12 + 9]!,
          posedPositions[v * 3 + 1]! - blend[v * 12 + 10]!,
          posedPositions[v * 3 + 2]! - blend[v * 12 + 11]!,
        ).applyMatrix3(inverse);
        positions[v * 3] = p.x;
        positions[v * 3 + 1] = p.y;
        positions[v * 3 + 2] = p.z;
      });
      band.relaxed = true;
    }
    for (const buffer of buffers) buffer.needsUpdate = true;
  };
  return { update };
}
