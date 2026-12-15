import * as THREE from "three";

import type { ArmLimb, Field } from "./pandaShape";
import { roundCone, smin, smooth } from "./sdfMesh";

// The grown panda's raised shoulder. Its arm is one skin with its body, and no blend of bone
// turns carries that skin from the hang to the wave: it folds into a flap on the shoulder and a web
// down the flank. So the shape a raised shoulder should have is modeled outright (the body and the
// posed arm, melted together with a round armpit), the skinned skin is settled onto it, and the
// difference is kept as morph targets that the lift drives. An arm at rest has none of it.

// The poses a morph target is made at: how raised (a share of the full lift), and where the
// forearm's swing is (-1 to 1). The elbow's bend swings with every wag, and a shape settled at one
// bend rolls up at another, so the raised arm has one at each end of the swing too.
const AT = [
  { raise: 0.3, swing: 0 },
  { raise: 0.55, swing: 0 },
  { raise: 0.8, swing: 0 },
  { raise: 1, swing: -1 },
  { raise: 1, swing: 0 },
  { raise: 1, swing: 1 },
] as const;
// How far from the shoulder, at rest, the skin is settled: wholly within the first, then fading out
// to the second. The arm's own skin is settled further down, round the elbow.
const REACH = [0.62, 0.84] as const;
const ARM_REACH = [0.82, 1.02] as const;
/** How wide the armpit's round is where the raised arm leaves the body. */
const ARMPIT = 0.17;
/** And the round of the bent elbow. */
const ELBOW = 0.14;
/** Passes of spreading the skin evenly over the shape, and how far each moves a vertex. */
const PASSES = 40;
const STEP = 0.8;
/** The step for the shape's slope (figure units). */
const H = 0.003;
/** The grid the shape is sampled on while the skin spreads, and how far past the skin it reaches. */
const CELL = 0.03;
const MARGIN = 0.3;

export interface ShoulderPose {
  skin: THREE.SkinnedMesh;
  /** The waving arm's upper arm and forearm bones, and the shoulder at rest. */
  arm: THREE.Bone;
  forearm: THREE.Bone;
  /** Its half shoulder bone. */
  half: THREE.Bone;
  shoulder: readonly [number, number, number];
  limb: ArmLimb;
  /** The figure without that arm, about the shoulder. */
  body: Field;
  /** Poses the rig at a share of the full lift and of the swing, or back at rest (0). */
  pose(raise: number, swing: number): void;
}

/**
 * The settled vertices' neighborhoods: `vertices` lists them and then the border vertices beside
 * them, and vertex `s` (a settled one) neighbors `list[start[s]..start[s + 1]]`, by place there.
 */
function neighborhoods(index: ArrayLike<number>, place: Int32Array, vertices: number[]) {
  const around = vertices.map(() => new Set<number>());
  const placed = (v: number) => {
    if (place[v]! < 0) place[v] = vertices.push(v) - 1;
    return place[v]!;
  };
  for (let f = 0; f < index.length; f += 3)
    for (let k = 0; k < 3; k += 1) {
      const s = place[index[f + k]!]!;
      if (s < 0 || s >= around.length) continue;
      around[s]!.add(placed(index[f + ((k + 1) % 3)]!));
      around[s]!.add(placed(index[f + ((k + 2) % 3)]!));
    }
  const start = new Int32Array(around.length + 1);
  around.forEach((set, s) => (start[s + 1] = start[s]! + set.size));
  return { start, list: Int32Array.from(around.flatMap((set) => [...set])) };
}

/**
 * `field` sampled on a grid over the box from `lo` to `hi` as it is asked for, and read between its
 * samples: the skin asks for the same spots over and over, which the field itself answers slowly.
 */
function sampled(field: Field, lo: readonly number[], hi: readonly number[]) {
  const [nx, ny, nz] = [0, 1, 2].map((i) => Math.ceil((hi[i]! - lo[i]!) / CELL) + 2);
  const values = new Float32Array(nx! * ny! * nz!).fill(Number.NaN);
  const corner = (i: number, j: number, k: number) => {
    const at = i + nx! * (j + ny! * k);
    let d = values[at]!;
    if (Number.isNaN(d))
      d = values[at] = field(lo[0]! + i * CELL, lo[1]! + j * CELL, lo[2]! + k * CELL);
    return d;
  };
  const slope = [0, 0, 0];
  /** The distance at a point, leaving its slope there in `slope`. */
  const measure = (x: number, y: number, z: number) => {
    const u = Math.min(Math.max((x - lo[0]!) / CELL, 0), nx! - 1.001);
    const v = Math.min(Math.max((y - lo[1]!) / CELL, 0), ny! - 1.001);
    const w = Math.min(Math.max((z - lo[2]!) / CELL, 0), nz! - 1.001);
    const [i, j, k] = [Math.floor(u), Math.floor(v), Math.floor(w)];
    const [a, b, c] = [u - i, v - j, w - k];
    // Summed by hand rather than over arrays: the settle loop calls this millions of times.
    let d = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let n = 0; n < 8; n += 1) {
      const p = n & 1;
      const q = (n >> 1) & 1;
      const r = n >> 2;
      const value = corner(i + p, j + q, k + r);
      const wx = p ? a : 1 - a;
      const wy = q ? b : 1 - b;
      const wz = r ? c : 1 - c;
      d += value * wx * wy * wz;
      sx += value * (p ? 1 : -1) * wy * wz;
      sy += value * (q ? 1 : -1) * wx * wz;
      sz += value * (r ? 1 : -1) * wx * wy;
    }
    slope[0] = sx / CELL;
    slope[1] = sy / CELL;
    slope[2] = sz / CELL;
    return d;
  };
  return { measure, slope };
}

/**
 * Adds the raised shoulder's morph targets to `skin` and returns what sets them each frame from how
 * far the arm is raised (0 to 1) and where its forearm's swing is.
 */
export function shoulderMorph(o: ShoulderPose) {
  const { skin, limb, body } = o;
  const geometry = skin.geometry;
  const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
  const normals = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const skinIndex = geometry.getAttribute("skinIndex");
  const skinWeight = geometry.getAttribute("skinWeight");
  const [sx, sy, sz] = o.shoulder;

  // The skin settled, and how much of the settled shape each vertex takes.
  const vertices: number[] = [];
  const mask: number[] = [];
  // How much of the settled shape's shading each takes: the shoulder's, not the arm's, whose
  // own shading runs on over the elbow, where a shape's would show as a line.
  const lit: number[] = [];
  // The bones that carry the arm: its own, its forearm's, and its half shoulder's.
  const carries = new Set([o.arm, o.forearm, o.half].map((b) => skin.skeleton.bones.indexOf(b)));
  for (let v = 0; v < positions.count; v += 1) {
    const x = positions.getX(v);
    if (x * sx <= 0) continue;
    const far = Math.hypot(x - sx, positions.getY(v) - sy, positions.getZ(v) - sz);
    let held = 0;
    for (let k = 0; k < 4; k += 1)
      if (carries.has(skinIndex.getComponent(v, k))) held += skinWeight.getComponent(v, k);
    const m = Math.max(
      smooth(REACH[1], REACH[0], far),
      smooth(0.2, 0.8, held) * smooth(ARM_REACH[1], ARM_REACH[0], far),
    );
    if (m <= 0) continue;
    vertices.push(v);
    mask.push(m);
    lit.push(smooth(REACH[1], REACH[0], far));
  }
  const count = vertices.length;
  const place = new Int32Array(positions.count).fill(-1);
  vertices.forEach((v, s) => (place[v] = s));
  const { start, list } = neighborhoods(geometry.getIndex()!.array, place, vertices);

  const morphs = AT.map(({ raise, swing }) => {
    o.pose(raise, swing);
    const bones = skin.skeleton.bones;
    const matrices = bones.map((bone, b) =>
      new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, skin.skeleton.boneInverses[b]!),
    );
    // Each vertex's blended skinning matrix, and where it carries the vertex.
    const blends: THREE.Matrix4[] = [];
    const settled = new Float64Array(vertices.length * 3);
    const at = new THREE.Vector3();
    vertices.forEach((v, s) => {
      const blend = new THREE.Matrix4();
      blend.elements.fill(0);
      for (let k = 0; k < 4; k += 1) {
        const w = skinWeight.getComponent(v, k);
        if (w === 0) continue;
        const { elements } = matrices[skinIndex.getComponent(v, k)]!;
        for (let i = 0; i < 16; i += 1) blend.elements[i]! += elements[i]! * w;
      }
      blends.push(blend);
      at.fromBufferAttribute(positions, v)
        .applyMatrix4(blend)
        .toArray(settled, s * 3);
    });

    // The posed arm: each half measured back in its bone's rest space, bridged where the forearm
    // has slid out from the elbow.
    const armMatrix = matrices[bones.indexOf(o.arm)]!;
    const foreMatrix = matrices[bones.indexOf(o.forearm)]!;
    const joint = new THREE.Vector3(...limb.joint);
    const bridge = roundCone(
      joint.clone().applyMatrix4(armMatrix).toArray(),
      joint.clone().applyMatrix4(foreMatrix).toArray(),
      limb.jointR,
      limb.jointR,
    );
    const q = new THREE.Vector3();
    const within = (field: Field, inverse: THREE.Matrix4, x: number, y: number, z: number) => {
      q.set(x, y, z).applyMatrix4(inverse);
      return field(q.x, q.y, q.z);
    };
    // The shoulder's slope follows the arm up, so the outline runs from the neck down over the
    // shoulder and out along the arm in one line, with no ball of a shoulder left standing.
    const crest = roundCone(
      limb.neck,
      new THREE.Vector3(...limb.crest).applyMatrix4(armMatrix).toArray(),
      limb.neckR,
      limb.crestR,
    );
    const armInverse = armMatrix.clone().invert();
    const foreInverse = foreMatrix.clone().invert();
    const shape: Field = (x, y, z) =>
      smin(
        smin(body(x, y, z), crest(x, y, z), 0.12),
        smin(
          Math.min(within(limb.upper, armInverse, x, y, z), bridge(x, y, z)),
          within(limb.fore, foreInverse, x, y, z),
          ELBOW,
        ),
        ARMPIT,
      );
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    settled.forEach((value, i) => {
      lo[i % 3] = Math.min(lo[i % 3]!, value - MARGIN);
      hi[i % 3] = Math.max(hi[i % 3]!, value + MARGIN);
    });
    const { measure, slope } = sampled(shape, lo, hi);
    for (let pass = 0; pass < PASSES; pass += 1)
      for (let s = 0; s < count; s += 1) {
        const from = start[s]!;
        const to = start[s + 1]!;
        const move = (STEP * mask[s]!) / (to - from || 1);
        const own = s * 3;
        let x = settled[own]!;
        let y = settled[own + 1]!;
        let z = settled[own + 2]!;
        let dx = 0;
        let dy = 0;
        let dz = 0;
        for (let n = from; n < to; n += 1) {
          const u = list[n]! * 3;
          dx += settled[u]! - x;
          dy += settled[u + 1]! - y;
          dz += settled[u + 2]! - z;
        }
        x += dx * move;
        y += dy * move;
        z += dz * move;
        // Onto the surface: fully where the mask is, so the fading edge stays with the bones.
        const d = measure(x, y, z) * smooth(0, 0.6, mask[s]!);
        const [gx, gy, gz] = slope as [number, number, number];
        const step = d / (gx * gx + gy * gy + gz * gz || 1);
        settled[own] = x - gx * step;
        settled[own + 1] = y - gy * step;
        settled[own + 2] = z - gz * step;
      }

    const position = new Float32Array(positions.count * 3);
    const normal = new Float32Array(positions.count * 3);
    const turn = new THREE.Matrix3();
    const to = new THREE.Vector3();
    const n = new THREE.Vector3();
    const gradient = new THREE.Vector3();
    for (let s = 0; s < count; s += 1) {
      const v = vertices[s]!;
      const blend = blends[s]!;
      at.fromArray(settled, s * 3);
      const { x, y, z } = at;
      const d = shape(x, y, z);
      gradient.set(shape(x + H, y, z) - d, shape(x, y + H, z) - d, shape(x, y, z + H) - d);
      to.copy(at).applyMatrix4(blend.clone().invert());
      position[v * 3] = to.x - positions.getX(v);
      position[v * 3 + 1] = to.y - positions.getY(v);
      position[v * 3 + 2] = to.z - positions.getZ(v);
      turn.setFromMatrix4(blend);
      n.fromBufferAttribute(normals, v)
        .applyMatrix3(turn)
        .normalize()
        .lerp(gradient.normalize(), smooth(0, 0.6, lit[s]!))
        .applyMatrix3(turn.invert())
        .normalize();
      normal[v * 3] = n.x - normals.getX(v);
      normal[v * 3 + 1] = n.y - normals.getY(v);
      normal[v * 3 + 2] = n.z - normals.getZ(v);
    }
    return { position, normal };
  });
  o.pose(0, 0);

  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = morphs.map((m) => new THREE.BufferAttribute(m.position, 3));
  geometry.morphAttributes.normal = morphs.map((m) => new THREE.BufferAttribute(m.normal, 3));
  skin.updateMorphTargets();
  const influences = skin.morphTargetInfluences!;
  // Below the full lift the shape is blended between the poses it was made at, as close together
  // as the elbow's bend allows: one far from the pose it is worn in raises a spur at the elbow.
  const steps = AT.filter((at) => at.raise < 1).map((at) => at.raise);
  const full = AT.length - 3;
  return (raised: number, swing: number) => {
    steps.forEach((at, i) => {
      const before = steps[i - 1] ?? 0;
      const after = steps[i + 1] ?? 1;
      influences[i] =
        raised < at
          ? Math.max(0, (raised - before) / (at - before))
          : Math.max(0, (after - raised) / (after - at));
    });
    const up = Math.max(0, (raised - steps[steps.length - 1]!) / (1 - steps[steps.length - 1]!));
    const out = Math.min(Math.max(swing, -1), 1);
    influences[full] = up * Math.max(-out, 0);
    influences[full + 1] = up * (1 - Math.abs(out));
    influences[full + 2] = up * Math.max(out, 0);
  };
}
