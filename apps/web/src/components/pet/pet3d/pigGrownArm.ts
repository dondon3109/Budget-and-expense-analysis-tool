import * as THREE from "three";

import { ELBOW as REST_ELBOW, SHOULDER, SHOULDER_R, WRIST as REST_WRIST } from "./pigGrownShape";
import { meshNeighbors, meshSdf, relaxMesh, roundCone, smin } from "./sdfMesh";

// The grown pig's arms: each a smooth tube from a round shoulder, inside the vest's armhole, past a
// soft elbow to the wrist, with a real hand (three fingers and a thumb) on the end. They hang
// relaxed, a little clear of the belly. The waving one is swept afresh each frame along its new
// line, so no skin is ever stretched or torn at the shoulder.

/** The arm at rest (the right one): elbow and wrist, out and down from the shoulder. */
const ELBOW = new THREE.Vector3(...REST_ELBOW);
const WRIST = new THREE.Vector3(...REST_WRIST);
/** The raised arm's two directions (the right one): the upper arm out, the forearm up. */
const RAISED = {
  upper: new THREE.Vector3(1, -0.2, 0.24),
  fore: new THREE.Vector3(0.2, 1, 0.12),
};
/** How far the forearm swings each way, and the upper arm with it (radians). */
const SWING = 0.2;
const SWAY = 0.05;
/** How far the elbow drops on the way up, so the arm never passes through a level bar (radians). */
const DIP = 0.45;
/** How far before and after the elbow the line bends. */
const BEND = 0.25;
/** How thick the arm is along it, from the shoulder (0) to the wrist (1). */
const PROFILE: [number, number][] = [
  [0, SHOULDER_R],
  [0.14, 0.26],
  [0.3, 0.25],
  [0.5, 0.232],
  [0.64, 0.222],
  [0.86, 0.185],
  [1, 0.13],
];
const HAND_SCALE = 1.5;
const RINGS = { cap: 8, arm: 44, round: 32 };

function thickness(t: number) {
  for (let i = 1; i < PROFILE.length; i += 1) {
    const [t1, r1] = PROFILE[i]!;
    if (t > t1) continue;
    const [t0, r0] = PROFILE[i - 1]!;
    const q = (t - t0) / (t1 - t0);
    return r0 + (r1 - r0) * q * q * (3 - 2 * q);
  }
  return PROFILE[PROFILE.length - 1]![1];
}

/**
 * A hand in its own frame: the wrist at the origin, fingers toward +y, the palm facing +z, and the
 * thumb on the +x side (`thumb` -1 mirrors it).
 */
function handGeometry(thumb: number) {
  const finger = (x: number, length: number) => {
    const low = roundCone([x, 0.17, 0], [x * 1.22, 0.17 + length * 0.6, 0.012], 0.047, 0.042);
    const tip = roundCone(
      [x * 1.22, 0.17 + length * 0.6, 0.012],
      [x * 1.34, 0.17 + length, 0.05],
      0.042,
      0.035,
    );
    return (px: number, py: number, pz: number) => smin(low(px, py, pz), tip(px, py, pz), 0.02);
  };
  const fingers = [finger(-0.07, 0.16), finger(0.004, 0.19), finger(0.076, 0.175)];
  const thumbs = smin2(
    roundCone([thumb * 0.06, 0.055, 0.01], [thumb * 0.155, 0.13, 0.045], 0.064, 0.047),
    roundCone([thumb * 0.155, 0.13, 0.045], [thumb * 0.185, 0.215, 0.07], 0.047, 0.037),
  );
  const wrist = roundCone([0, -0.07, 0], [0, 0.07, 0], 0.085, 0.097);
  const palm = roundCone([0, 0.07, 0], [0, 0.17, 0], 0.108, 0.108);
  const field = (x: number, y: number, z: number) => {
    // The palm is flatter than it is wide.
    let d = smin(wrist(x, y, z), palm(x * 0.9, y, z * 1.4) * 0.72, 0.05);
    let f = Infinity;
    for (const part of fingers) f = Math.min(f, part(x, y, z));
    d = smin(d, f, 0.035);
    return smin(d, thumbs(x, y, z), 0.035);
  };
  const mesh = meshSdf(field, [-0.3, -0.2, -0.16], [0.3, 0.44, 0.18], 0.012);
  relaxMesh(mesh, meshNeighbors(mesh.indices, mesh.positions.length / 3), 2, 1);
  return mesh;
}

function smin2(a: ReturnType<typeof roundCone>, b: ReturnType<typeof roundCone>) {
  return (x: number, y: number, z: number) => smin(a(x, y, z), b(x, y, z), 0.02);
}

let hands: ReturnType<typeof handGeometry>[] | null = null;

/** The attributes the skin's material reads: a color, a hoof field, and a crease per vertex. */
function skinned(geometry: THREE.BufferGeometry, color: THREE.Color, count: number) {
  const colors = new Float32Array(count * 3);
  for (let v = 0; v < count; v += 1) color.toArray(colors, v * 3);
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("hoof", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("crease", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  return geometry;
}

/** A ball along the arm (figure space) that the clothes must stay clear of. */
export interface Ball {
  at: THREE.Vector3;
  r: number;
}
const TRAIL = 12;

/** The arm on `side` (-1 the viewer's left), in its bone's frame (the shoulder at the origin). */
function arm(side: number, material: THREE.Material, color: THREE.Color) {
  const flip = (v: THREE.Vector3) => new THREE.Vector3(v.x * side, v.y, v.z);
  const shoulder = flip(new THREE.Vector3(...SHOULDER));
  const elbow = flip(ELBOW).sub(shoulder);
  const wrist = flip(WRIST).sub(shoulder);
  const rest = { upper: elbow.clone().normalize(), fore: wrist.clone().sub(elbow).normalize() };
  const lengths = { upper: elbow.length(), fore: wrist.distanceTo(elbow) };

  const rings = RINGS.cap + RINGS.arm;
  const columns = RINGS.round + 1;
  const count = (rings + 1) * columns;
  const tube = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const normal = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  tube.setAttribute("position", position);
  tube.setAttribute("normal", normal);
  const indices: number[] = [];
  for (let j = 0; j < rings; j += 1)
    for (let i = 0; i < RINGS.round; i += 1) {
      const a = j * columns + i;
      const b = a + columns;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  tube.setIndex(indices);
  skinned(tube, color, count);

  hands ??= [handGeometry(1), handGeometry(-1)];
  // The left hand's thumb points forward at rest and toward the head when raised.
  const shape = hands[side < 0 ? 0 : 1]!;
  const handShape = new THREE.BufferGeometry();
  handShape.setAttribute("position", new THREE.BufferAttribute(shape.positions, 3));
  handShape.setAttribute("normal", new THREE.BufferAttribute(shape.normals, 3));
  handShape.setIndex(new THREE.BufferAttribute(shape.indices, 1));
  skinned(handShape, color, shape.positions.length / 3);

  const group = new THREE.Group();
  const hand = new THREE.Mesh(handShape, material);
  hand.scale.setScalar(HAND_SCALE);
  for (const mesh of [new THREE.Mesh(tube, material), hand]) {
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  // Where the arm is now, as balls from the shoulder to the fingertips: the clothes ride on it.
  const trail: Ball[] = Array.from({ length: TRAIL + 2 }, () => ({
    at: new THREE.Vector3(),
    r: 0,
  }));
  const at = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const out = new THREE.Vector3();
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const basis = new THREE.Matrix4();

  /** Sweeps the tube along the arm whose segments point `upper` and `fore`, its palm facing `palm`. */
  function sweep(upper: THREE.Vector3, fore: THREE.Vector3, palm: THREE.Vector3) {
    const bend = upper.clone().multiplyScalar(lengths.upper);
    const end = fore.clone().multiplyScalar(lengths.fore).add(bend);
    const path = new THREE.CurvePath<THREE.Vector3>();
    const before = bend.clone().addScaledVector(upper, -BEND);
    const after = bend.clone().addScaledVector(fore, BEND);
    path.add(new THREE.LineCurve3(new THREE.Vector3(), before));
    path.add(new THREE.QuadraticBezierCurve3(before, bend, after));
    path.add(new THREE.LineCurve3(after, end));
    // A normal carried along the path, so the rings never twist.
    u.set(0, 0, 1);
    for (let j = 0; j <= rings; j += 1) {
      const along = j - RINGS.cap;
      const t = Math.max(along / RINGS.arm, 0);
      // Past the root, a quarter turn closing it inside the shoulder.
      const turn = Math.min(along / RINGS.cap, 0) * (Math.PI / 2);
      path.getPointAt(t, at);
      path.getTangentAt(t, tangent);
      u.addScaledVector(tangent, -u.dot(tangent)).normalize();
      v.crossVectors(tangent, u);
      const r = thickness(t);
      for (let i = 0; i <= RINGS.round; i += 1) {
        const a = (i / RINGS.round) * Math.PI * 2;
        out.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
        n.copy(out).multiplyScalar(Math.cos(turn)).addScaledVector(tangent, Math.sin(turn));
        p.copy(at).addScaledVector(n, r);
        const k = j * columns + i;
        position.setXYZ(k, p.x, p.y, p.z);
        normal.setXYZ(k, n.x, n.y, n.z);
      }
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
    for (let k = 0; k <= TRAIL; k += 1) {
      path.getPointAt(k / TRAIL, trail[k]!.at).add(shoulder);
      trail[k]!.r = thickness(k / TRAIL);
    }
    // The hand carries on from the wrist, its palm as near `palm` as the forearm allows.
    hand.position.copy(end).addScaledVector(fore, -0.015);
    trail[TRAIL + 1]!.at.copy(end).add(shoulder).addScaledVector(fore, 0.17);
    trail[TRAIL + 1]!.r = 0.15;
    u.copy(palm).addScaledVector(fore, -palm.dot(fore)).normalize();
    v.crossVectors(fore, u);
    basis.makeBasis(v, fore, u);
    hand.quaternion.setFromRotationMatrix(basis);
  }

  /** Which way the hanging hand's palm faces: in toward the body. */
  const inward = new THREE.Vector3(-side, 0, 0.15).normalize();
  const hang = () => sweep(rest.upper, rest.fore, inward);
  hang();

  // Raising: each segment turns by its own angle in the picture's plane, out from the body and up.
  const raised = {
    upper: flip(RAISED.upper).normalize(),
    fore: flip(RAISED.fore).normalize(),
  };
  const angle = (d: THREE.Vector3) => Math.atan2(d.y, side * d.x);
  const toward = (part: "upper" | "fore", share: number, turn: number, into: THREE.Vector3) => {
    const a = THREE.MathUtils.lerp(angle(rest[part]), angle(raised[part]), share) + turn;
    const depth = THREE.MathUtils.lerp(rest[part].z, raised[part].z, share);
    return into.set(side * Math.cos(a), Math.sin(a), depth);
  };
  const upper = new THREE.Vector3();
  const fore = new THREE.Vector3();
  const palm = new THREE.Vector3();
  let hanging = true;

  return {
    group,
    trail,
    /**
     * Draws the wave at `fold` (0 hanging as at rest, 1 up), with the upper arm's sway `wag` and
     * the forearm's swing `follow`.
     */
    pose: (fold: number, wag: number, follow: number) => {
      if (fold <= 0.001) {
        if (!hanging) hang();
        hanging = true;
        return;
      }
      hanging = false;
      const k = THREE.MathUtils.smoothstep(fold, 0.15, 1);
      // The forearm leads and the elbow drops as it comes out, so the arm is always bent.
      const lead = THREE.MathUtils.smoothstep(fold, 0, 0.7);
      toward("upper", k, -SWAY * wag * k - DIP * Math.sin(Math.PI * fold), upper).normalize();
      toward("fore", lead, -SWING * follow * k, fore);
      // It comes up in front, never flat out to the side.
      fore.z += 0.5 * Math.sin(Math.PI * lead);
      fore.normalize();
      palm.copy(inward).lerp(n.set(0, 0, 1), THREE.MathUtils.smoothstep(fold, 0.25, 0.85));
      sweep(upper, fore, palm.normalize());
    },
  };
}

/**
 * The two arms, hung on their bones: the left one waves, the right one rests. `material` is the
 * skin's and `color` its plain color.
 */
export function grownArms(
  bones: readonly THREE.Object3D[],
  material: THREE.Material,
  color: THREE.Color,
) {
  const arms = [arm(-1, material, color), arm(1, material, color)];
  arms.forEach(({ group }, i) => bones[i]!.add(group));
  return { pose: arms[0]!.pose, trail: arms[0]!.trail };
}
