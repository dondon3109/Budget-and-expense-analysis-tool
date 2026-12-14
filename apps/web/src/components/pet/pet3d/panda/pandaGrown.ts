import { bound, cross, dot, mirror, sub, unit, type Vec3 } from "../sdfMesh";
import { pandaHand, STAFF_R } from "./pandaHand";
import { ARM_L, ARM_R, BODY, EAR_L, EAR_R, ELBOW_AT, HEAD } from "./pigSkin";
import type { Claw, Field, Figure } from "./pandaShape";
import type { PandaShape } from "./pandaStages";
import { ellipsoid, roundCone, smax, smin, smooth } from "./sdfMesh";

// The grown panda (Adult and Legend): a plush standing panda, after the reference toy's photo. A
// wide round head with full cheeks sits on sloping shoulders, thick arms flow out of the black fur
// down to clawed paws, a round belly carries a white oval, and two chunky legs end in feet that
// reach forward flat on the floor. It is modeled straight in figure units (the floor is y = 0), not
// scaled from the Baby's head like the younger stages, which keep their own builder
// (pandaShape.ts).

/** The head: a round crown over a wider pair of cheeks, so it is widest low down. */
const CROWN = { y: 3.33, rx: 0.66, ry: 0.56, rz: 0.6 };
const CHEEKS = { y: 3.11, z: 0.03, rx: 0.75, ry: 0.42, rz: 0.57, blend: 0.3 };
/** The short raised muzzle and the nose on its top. */
const MUZZLE = { y: 3.01, z: 0.56, rx: 0.3, ry: 0.21, rz: 0.25 };
const NOSE = { at: [0, 3.11, 0.8] as Vec3, radii: [0.125, 0.077, 0.07] as Vec3 };
/** Big round ears on the head's top corners, half sunk, cupped in front. */
const EAR = { x: 0.6, y: 3.74, z: -0.05, r: 0.28, thick: 0.14, turn: 0.22, tilt: 0.2 };

/** The torso: a round belly under a narrower chest, so it is a pear from the front. */
const BELLY = { y: 1.57, z: 0.09, rx: 0.91, ry: 0.87, rz: 0.82 };
const CHEST = { y: 2.18, z: 0, rx: 0.72, ry: 0.68, rz: 0.6, blend: 0.45 };
/**
 * A slope from beside the neck to each shoulder's pivot, so the outline runs from under the cheek
 * into the arm in one curve, and a raised arm leaves a rounded shoulder behind.
 */
const SLOPE = { from: [0.24, 2.5, -0.05] as Vec3, r: 0.38, to: 0.31, blend: 0.24 };
/**
 * Each arm (the right one; the left mirrors it): a ball at the pivot inside the shoulder, and a
 * thick limb bowed out from it that tapers gently to the wrist.
 */
const ARM = {
  pivot: [0.51, 2.3, -0.02] as Vec3,
  bow: [1.1, 2.02, -0.02] as Vec3,
  wrist: [1.13, 1.34, 0.08] as Vec3,
  shoulderR: 0.31,
  wristR: 0.2,
  paw: 0.335,
};
/** How far each paw's pads turn in from facing forward (radians): in toward the thigh, unseen at rest. */
const PALM_IN = 1.75;
/** Each leg (the right one): a thick thigh down to the ankle, and a foot reaching forward. */
const LEG = {
  hip: [0.45, 1.12, -0.06] as Vec3,
  ankle: [0.5, 0.36, 0] as Vec3,
  hipR: 0.42,
  ankleR: 0.3,
  foot: [0.52, 0.2, 0.25] as Vec3,
  footRadii: [0.33, 0.25, 0.49] as Vec3,
  // A round haunch behind each thigh, so the back runs down into the leg in one line.
  haunch: [0.42, 1.06, -0.13] as Vec3,
  haunchRadii: [0.34, 0.52, 0.42] as Vec3,
  footBlend: 0.2,
  blend: 0.3,
};
/** How wide the head's blend into the body is. */
const NECK = 0.14;

/**
 * The black fur's upper edge, one smooth curve all the way round: its height by the direction from
 * the body's axis, level with the neck at the sides, dipping under the chin, and a little lower at
 * the nape.
 */
const COLLAR = { side: 2.84, chin: 0.24, nape: 0.05 };
/**
 * The white oval on the belly: the reach of an ellipsoid that runs back only from depth `z`, so it
 * is an oval from the front and its edge round the flanks is one smooth curve, with no corners.
 */
const OVAL = { y: 1.62, z: 0.66, rx: 0.78, ry: 0.65, rz: 0.6 };
/** The eye patches: tear drops leaning down and out (see `PATCH` in pandaShape.ts). */
const PATCH = { x: 0.34, y: 3.3, rx: 0.19, ry: 0.3, tilt: 0.62, drop: 0.35 };

const EYE = { x: 0.27, y: 3.36 };
/** The face's size next to the Baby's, for the eyes, mouth, and teeth. */
const SCALE = 0.75;

const inEllipsoid =
  (at: Vec3, radii: Vec3): Field =>
  (x, y, z) =>
    ellipsoid(x - at[0], y - at[1], z - at[2], radii[0], radii[1], radii[2]);

/** The quadratic Bézier curve from `a` to `c` bent toward `b`, at `t`. */
function bezier(a: Vec3, b: Vec3, c: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const at = (i: 0 | 1 | 2) => u * u * a[i] + 2 * u * t * b[i] + t * t * c[i];
  return [at(0), at(1), at(2)];
}

const skull: Field = (x, y, z) =>
  smin(
    ellipsoid(x, y - CROWN.y, z, CROWN.rx, CROWN.ry, CROWN.rz),
    ellipsoid(x, y - CHEEKS.y, z - CHEEKS.z, CHEEKS.rx, CHEEKS.ry, CHEEKS.rz),
    CHEEKS.blend,
  );

const torso: Field = (x, y, z) =>
  smin(
    ellipsoid(x, y - BELLY.y, z - BELLY.z, BELLY.rx, BELLY.ry, BELLY.rz),
    ellipsoid(x, y - CHEST.y, z - CHEST.z, CHEST.rx, CHEST.ry, CHEST.rz),
    CHEST.blend,
  );

const slopes = [-1, 1].map((side) =>
  roundCone(mirror(side, SLOPE.from), mirror(side, ARM.pivot), SLOPE.r, SLOPE.to),
);
/** The body with its shoulders; the two slopes meet under the chin without a crease. */
const trunk: Field = (x, y, z) =>
  smin(torso(x, y, z), smin(slopes[0]!(x, y, z), slopes[1]!(x, y, z), 0.3), SLOPE.blend);

/** The arm on `side` (-1 viewer's left, 1 right), meshed apart and turned whole by its bones. */
function arm(side: number, grips: boolean) {
  const steps = 24;
  const pivot = mirror(side, ARM.pivot);
  const points = Array.from({ length: steps + 1 }, (_, i) =>
    bezier(pivot, mirror(side, ARM.bow), mirror(side, ARM.wrist), i / steps),
  );
  const radius = (t: number) => ARM.shoulderR + (ARM.wristR - ARM.shoulderR) * t;
  const wrist = points[steps]!;
  const forearm = unit(sub(wrist, points[steps - 3]!));
  // The palm turns in toward the thigh at rest, so a raised arm shows it to the viewer. The
  // Legend's right paw grips its staff instead.
  const hand = grips
    ? pandaHand(wrist, forearm, mirror(side, [-1, 0, 0]), ARM.paw, STAFF_R)
    : pandaHand(wrist, forearm, mirror(side, [-Math.sin(PALM_IN), 0, Math.cos(PALM_IN)]), ARM.paw);
  const segments = points
    .slice(1)
    .map((end, i) => roundCone(points[i]!, end, radius(i / steps), radius((i + 1) / steps)));
  const ball: Field = (x, y, z) =>
    Math.hypot(x - pivot[0], y - pivot[1], z - pivot[2]) - ARM.shoulderR;
  const distance: Field = (x, y, z) => {
    let d = Infinity;
    for (const segment of segments) d = Math.min(d, segment(x, y, z));
    // A wide enough blend that the paw swells out of the wrist with no step.
    return smin(d, hand.distance(x, y, z), 0.12);
  };
  return {
    shoulder: pivot,
    pivot,
    ball,
    ballR: ARM.shoulderR,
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
    joined: (rest: number, x: number, y: number, z: number) => Math.min(rest, distance(x, y, z)),
  };
}

function leg(side: number) {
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

function ear(side: number) {
  const center = mirror(side, [EAR.x, EAR.y, EAR.z]);
  const facing = unit([side * Math.sin(EAR.turn), Math.sin(EAR.tilt), Math.cos(EAR.turn)]);
  const across = unit(cross([0, 1, 0], facing));
  const up = cross(facing, across);
  return {
    bound: { center, reach: EAR.r * 1.1 },
    distance: (x: number, y: number, z: number) => {
      const p = sub([x, y, z], center);
      const [u, w, n] = [dot(p, across), dot(p, up), dot(p, facing)];
      const bun = ellipsoid(u, w, n, EAR.r, EAR.r * 0.95, EAR.thick);
      const cup = ellipsoid(
        u,
        w - 0.03,
        n - EAR.thick * 1.15,
        EAR.r * 0.55,
        EAR.r * 0.5,
        EAR.thick * 0.55,
      );
      return smax(bun, -cup, 0.05);
    },
  };
}

/** One claw off each fingertip, and four along the front of each foot just above the floor. */
function claws(arms: ReturnType<typeof arm>[], legs: ReturnType<typeof leg>[]): Claw[] {
  const out: Claw[] = [];
  arms.forEach(({ hand }, side) => {
    for (const { at, dir } of hand.claws)
      out.push({ bone: 10 + side, at, dir, size: ARM.shoulderR * 0.19 });
  });
  legs.forEach((leg, side) => {
    for (const k of [-1.5, -0.5, 0.5, 1.5]) {
      const x = leg.foot[0] + k * LEG.footRadii[0] * 0.38;
      const y = 0.09;
      // Step back from in front of the foot onto its surface.
      let z = 1.4;
      for (let i = 0; i < 100; i += 1) {
        const d = leg.distance(x, y, z);
        if (d < 0.0005) break;
        z -= Math.max(d, 0.001);
      }
      out.push({ bone: 8 + side, at: [x, y, z], dir: unit([k * 0.12, -0.35, 1]), size: 0.072 });
    }
  });
  return out;
}

export function grownFigure(S: PandaShape): Figure {
  const arms = [arm(-1, false), arm(1, S.outfit)];
  const legs = [leg(-1), leg(1)];
  const ears = [ear(-1), ear(1)];
  const nose = inEllipsoid(NOSE.at, NOSE.radii);
  const muzzle = inEllipsoid([0, MUZZLE.y, MUZZLE.z], [MUZZLE.rx, MUZZLE.ry, MUZZLE.rz]);
  const snout: Field = (x, y, z) => smin(muzzle(x, y, z), nose(x, y, z), 0.03);
  const parts = [
    ...legs.map(({ bound, distance }) => ({ bound, distance, blend: LEG.blend })),
    ...ears.map(({ bound, distance }) => ({ bound, distance, blend: 0.05 })),
  ];

  const distance: Field = (x, y, z) => {
    let d = smin(trunk(x, y, z), skull(x, y, z), NECK);
    for (const { bound: b, distance: part, blend } of parts) {
      // Far points skip a part's exact distance.
      const [cx, cy, cz] = b.center;
      if (Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - b.reach < d + 0.08 + blend)
        d = smin(d, part(x, y, z), blend);
    }
    return smin(d, snout(x, y, z), 0.07);
  };

  /** How black a surface point is: the fur's edges, the belly oval, the patches, ears, and arms. */
  function black([x, y, z]: Vec3, d: Float64Array, nearest: number, snoutAmount: number): number {
    let amount = 0;
    for (const part of [EAR_L, EAR_R, ARM_L, ARM_R])
      amount = Math.max(amount, smooth(0.04, 0, d[part]! - nearest));
    const r = Math.hypot(x, z) || 1;
    const facing = z / r;
    const edge =
      COLLAR.side -
      COLLAR.chin * Math.max(facing, 0) ** 2 -
      COLLAR.nape * Math.max(-facing, 0) ** 2;
    const behind = Math.max(OVAL.z - z, 0) / OVAL.rz;
    const oval = Math.hypot(x / OVAL.rx, (y - OVAL.y) / OVAL.ry, behind);
    const white = smooth(1.03, 0.96, oval);
    const below = smooth(-0.025, 0.025, edge - y) * (1 - white) * (1 - snoutAmount);
    // The ears sit far above the edge, so only the trunk, head, and legs are under it.
    if (Math.min(d[BODY]!, d[HEAD]!) < 1e8) amount = Math.max(amount, below);
    const onHead = smooth(0.04, 0, d[HEAD]! - nearest) * (1 - snoutAmount);
    if (onHead > 0 && z > 0) {
      const hx = Math.abs(x) - PATCH.x;
      const hy = y - PATCH.y;
      const [c, s] = [Math.cos(PATCH.tilt), Math.sin(PATCH.tilt)];
      const along = -hx * s + hy * c;
      const across = (hx * c + hy * s) / (1 - PATCH.drop * (along / PATCH.ry));
      const out = Math.hypot(across / PATCH.rx, along / PATCH.ry);
      amount = Math.max(amount, onHead * smooth(1.08, 0.92, out));
    }
    return amount;
  }

  return {
    arms,
    legs,
    ears,
    trunk,
    head: skull,
    snout,
    nose,
    distance,
    face: {
      eye: EYE,
      smile: { y: 2.92, halfWidth: 0.07, lineHalfWidth: 0.19 },
      blush: { x: 0.52, y: 3.07, radius: 0.15 },
      scale: SCALE,
      sclera: true,
    },
    pivots: {
      head: [0, 2.68, 0],
      ears: [
        [-EAR.x, EAR.y, 0],
        [EAR.x, EAR.y, 0],
      ],
      snout: [0, MUZZLE.y, MUZZLE.z],
      legs: [mirror(-1, LEG.hip), LEG.hip],
    },
    noseBead: NOSE,
    claws: claws(arms, legs),
    black,
    // Its soles face the floor, so only its paws show pads.
    solePad: () => 0,
  };
}
