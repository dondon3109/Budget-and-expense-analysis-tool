import { bound, cross, dot, mirror, sub, unit, type Vec3 } from "../sdfMesh";
import type { pandaMitten } from "./pandaHand";
import type { ArmLimb, Field } from "./pandaShape";
import { ELBOW_AT } from "./pigSkin";
import { ellipsoid, roundCone, smax, smin, smooth } from "./sdfMesh";

// The grown figures' limbs, shared by the panda (pandaGrown.ts) and the pig (pigGrown.ts): an arm
// that is one skin with the body, and a short leg on a flat foot.

/** The quadratic Bézier curve from `a` to `c` bent toward `b`, at `t`. */
function bezier(a: Vec3, b: Vec3, c: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const at = (i: 0 | 1 | 2) => u * u * a[i] + 2 * u * t * b[i] + t * t * c[i];
  return [at(0), at(1), at(2)];
}

/** An ellipsoid at `at` with radii `radii`, as a field. */
export const inEllipsoid =
  (at: Vec3, radii: Vec3): Field =>
  (x, y, z) =>
    ellipsoid(x - at[0], y - at[1], z - at[2], radii[0], radii[1], radii[2]);

/** How far down the arm (a share of its length) the raised shoulder's slope runs. */
const CREST = 9 / 24;

/** A grown arm's proportions (the right one; the left mirrors it). */
export interface GrownArm {
  /** The pivot inside the shoulder, the bend's control point, and the wrist. */
  pivot: Vec3;
  bow: Vec3;
  wrist: Vec3;
  rootR: number;
  midR: number;
  wristR: number;
  /** Half how wide the hand is. */
  paw: number;
  /** How wide the arm's blend into the body is at its root, and below the armpit. */
  rootBlend: number;
  blend: number;
  /** How many cones the bend is drawn with: fewer mesh faster. An even number (the elbow). */
  steps: number;
  /** Shape the raised arm as one soft curve (see `ArmLimb.tube`). */
  curved?: boolean;
}

/** The arm on `side` (-1 viewer's left, 1 right): part of the body's skin, bent by its bones. */
export function grownArm(
  side: number,
  ARM: GrownArm,
  /** The inner end of the shoulder's slope (the right one), and how thick it is there. */
  slope: { from: Vec3; r: number },
  /** The hand on the end of it, from its wrist and the way the forearm runs. */
  handAt: (wrist: Vec3, forearm: Vec3) => ReturnType<typeof pandaMitten>,
) {
  const { steps } = ARM;
  const pivot = mirror(side, ARM.pivot);
  const points = Array.from({ length: steps + 1 }, (_, i) =>
    bezier(pivot, mirror(side, ARM.bow), mirror(side, ARM.wrist), i / steps),
  );
  const radius = (t: number) =>
    t < 0.5
      ? ARM.rootR + (ARM.midR - ARM.rootR) * t * 2
      : ARM.midR + (ARM.wristR - ARM.midR) * (t * 2 - 1);
  const wrist = points[steps]!;
  const forearm = unit(sub(wrist, points[steps - 3]!));
  const hand = handAt(wrist, forearm);
  // A fist's toes are melted on closely, so the cane shows between them.
  const wrapped = (d: number, x: number, y: number, z: number) =>
    hand.wrap ? smin(d, hand.wrap(x, y, z), 0.012) : d;
  const segments = points
    .slice(1)
    .map((end, i) => roundCone(points[i]!, end, radius(i / steps), radius((i + 1) / steps)));
  // A wide blend at the root, so the shoulder runs into the arm, narrowing below the armpit.
  const blends = segments.map(
    (_, i) => ARM.rootBlend + (ARM.blend - ARM.rootBlend) * smooth(0.14, 0.45, i / steps),
  );
  const ball: Field = (x, y, z) => Math.hypot(x - pivot[0], y - pivot[1], z - pivot[2]) - ARM.rootR;
  const distance: Field = (x, y, z) => {
    let d = Infinity;
    for (const segment of segments) d = Math.min(d, segment(x, y, z));
    // A wide enough blend that the paw swells out of the wrist with no step.
    return wrapped(smin(d, hand.distance(x, y, z), 0.12), x, y, z);
  };
  return {
    shoulder: pivot,
    pivot,
    ball,
    ballR: ARM.rootR,
    elbow: points[Math.round(steps * ELBOW_AT)]!,
    wrist,
    forearm,
    hand,
    front: unit(cross(cross(forearm, [0, 0.4, 1]), forearm)),
    along(x: number, y: number, z: number) {
      let best = Infinity;
      let at = 0;
      for (let i = 0; i < steps; i += 1) {
        const a = points[i]!;
        const ab = sub(points[i + 1]!, a);
        const ap = sub([x, y, z], a);
        const f = Math.min(Math.max(dot(ap, ab) / dot(ab, ab), 0), 1);
        const gap = Math.hypot(ap[0] - ab[0] * f, ap[1] - ab[1] * f, ap[2] - ab[2] * f);
        if (gap < best) {
          best = gap;
          at = (i + f) / steps;
        }
      }
      return at;
    },
    bound: bound(
      [...points, hand.palmAt, ...hand.tips],
      [
        ...points.map((_, i) => radius(i / steps)),
        hand.palmR,
        ...hand.tips.map(() => hand.fingerR),
      ],
    ),
    distance,
    piece: distance,
    limb: {
      upper: (x: number, y: number, z: number) =>
        Math.min(...segments.slice(0, steps / 2).map((segment) => segment(x, y, z))),
      // Short of the paw: the morph has faded out before it.
      fore: (x: number, y: number, z: number) =>
        Math.min(...segments.slice(steps / 2).map((segment) => segment(x, y, z))),
      joint: points[steps / 2]!,
      jointR: radius(0.5),
      neck: mirror(side, slope.from),
      neckR: slope.r,
      crest: points[Math.round(CREST * steps)]!,
      crestR: radius(Math.round(CREST * steps) / steps),
      tube: ARM.curved
        ? {
            elbow: points[Math.round(steps * ELBOW_AT)]!,
            wrist,
            rootR: ARM.rootR,
            midR: ARM.midR,
            wristR: ARM.wristR,
          }
        : undefined,
    } as ArmLimb,
    joined: (rest: number, x: number, y: number, z: number) => {
      let d = rest;
      segments.forEach((segment, i) => {
        d = Math.min(d, smin(rest, segment(x, y, z), blends[i]!));
      });
      // The paw swells out of the wrist only, never webbing to the body it hangs beside.
      const paw = smin(segments[steps - 1]!(x, y, z), hand.distance(x, y, z), 0.1);
      return wrapped(Math.min(d, paw), x, y, z);
    },
  };
}

/** A grown leg's proportions (the right one). */
export interface GrownLeg {
  hip: Vec3;
  ankle: Vec3;
  hipR: number;
  ankleR: number;
  foot: Vec3;
  footRadii: Vec3;
  /** A round haunch behind each thigh, so the back runs down into the leg in one line. */
  haunch: Vec3;
  haunchRadii: Vec3;
  footBlend: number;
}

/** The leg on `side`: a short thick thigh, a haunch behind it, and a foot flat on the floor. */
export function grownLeg(side: number, LEG: GrownLeg) {
  const hip = mirror(side, LEG.hip);
  const ankle = mirror(side, LEG.ankle);
  const foot = mirror(side, LEG.foot);
  const thigh = roundCone(hip, ankle, LEG.hipR, LEG.ankleR);
  const sole = inEllipsoid(foot, LEG.footRadii);
  const haunch = inEllipsoid(mirror(side, LEG.haunch), LEG.haunchRadii);
  return {
    foot,
    dir: unit(sub(ankle, hip)),
    bound: bound(
      [hip, ankle, foot, mirror(side, LEG.haunch)],
      [LEG.hipR, LEG.ankleR, Math.max(...LEG.footRadii), Math.max(...LEG.haunchRadii)],
    ),
    distance: (x: number, y: number, z: number) =>
      smax(
        smin(smin(thigh(x, y, z), sole(x, y, z), LEG.footBlend), haunch(x, y, z), 0.22),
        -y,
        0.07,
      ),
  };
}
