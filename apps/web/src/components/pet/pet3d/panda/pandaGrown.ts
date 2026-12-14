import { bound, cross, dot, mirror, sub, unit, type Vec3 } from "../sdfMesh";
import { pandaGrip, pandaMitten } from "./pandaHand";
import { ARM_L, ARM_R, BODY, EAR_L, EAR_R, ELBOW_AT, HEAD } from "./pigSkin";
import type { Claw, Field, Figure } from "./pandaShape";
import type { PandaShape } from "./pandaStages";
import { ellipsoid, roundCone, smax, smin, smooth } from "./sdfMesh";

// The grown panda (Adult and Legend): a plush standing panda, after the reference toy's photo. A
// big round head with full cheeks runs straight into sloping shoulders with no neck, thick arms
// flow out of them down to soft mitten paws, a pot belly carries a wide white oval, and two short
// legs end in feet that reach forward flat on the floor. It is modeled straight in figure units
// (the floor is y = 0, and it stands about 4 tall), not scaled from the Baby's head like the
// younger stages, which keep their own builder (pandaShape.ts). Unlike theirs, its arms are one
// skin with the body, so no seam or cap shows where they leave the shoulders.

/** The head: a round crown over a wider pair of cheeks, so it is widest low down. */
const CROWN = { y: 3.3, rx: 0.74, ry: 0.68, rz: 0.66 };
const CHEEKS = { y: 2.97, z: 0.04, rx: 0.86, ry: 0.49, rz: 0.63, blend: 0.3 };
/** The broad raised muzzle and the nose on its top. */
const MUZZLE = { y: 3.01, z: 0.66, rx: 0.36, ry: 0.25, rz: 0.31 };
const NOSE = { at: [0, 3.14, 0.945] as Vec3, radii: [0.149, 0.088, 0.078] as Vec3 };
/** Big round ears on the head's top corners, half sunk, cupped in front. */
const EAR = { x: 0.64, y: 3.8, z: -0.04, r: 0.25, thick: 0.14, turn: 0.22, tilt: 0.2 };

/** The torso: a pot belly under a narrower chest, a rounded pear from the front. */
const BELLY = { y: 1.36, z: 0.06, rx: 0.97, ry: 0.89, rz: 0.82 };
/** The belly's forward swell, so it is a real pot belly from the side. */
const POT = { y: 1.24, z: 0.36, rx: 0.76, ry: 0.68, rz: 0.72, blend: 0.3 };
const CHEST = { y: 2.06, z: 0, rx: 0.93, ry: 0.74, rz: 0.66, blend: 0.45 };
/**
 * A slope from under each cheek to each shoulder's pivot, so the outline runs from the head into
 * the arm in one straight sloping line, with no neck.
 */
const SLOPE = { from: [0.34, 2.62, -0.04] as Vec3, r: 0.37, to: 0.33, blend: 0.3 };
/**
 * Each arm (the right one; the left mirrors it): a thick limb from a pivot inside the shoulder,
 * angled out from the body and tapering gently to the wrist, ending in a mitten.
 */
const ARM = {
  pivot: [0.76, 2.19, -0.03] as Vec3,
  bow: [1.26, 1.93, -0.03] as Vec3,
  // Far enough out that the arm hangs clear of the belly: where they touch, the skin would web.
  wrist: [1.3, 1.22, 0.05] as Vec3,
  rootR: 0.32,
  midR: 0.262,
  wristR: 0.21,
  paw: 0.262,
  /** How wide the arm's blend into the body is at its root, and below the armpit. */
  rootBlend: 0.26,
  blend: 0.02,
};
/** How far each paw's pad turns in from facing forward (radians): in toward the thigh, unseen at rest. */
const PALM_IN = 1.85;
/** Each leg (the right one): a short thick thigh down to the ankle, and a foot reaching forward. */
const LEG = {
  hip: [0.5, 0.95, -0.06] as Vec3,
  ankle: [0.56, 0.34, 0] as Vec3,
  hipR: 0.41,
  ankleR: 0.31,
  foot: [0.575, 0.19, 0.22] as Vec3,
  footRadii: [0.33, 0.24, 0.47] as Vec3,
  // A round haunch behind each thigh, so the back runs down into the leg in one line.
  haunch: [0.45, 0.94, -0.14] as Vec3,
  haunchRadii: [0.35, 0.44, 0.42] as Vec3,
  footBlend: 0.2,
  blend: 0.22,
};
/** The little white tail low on the back. */
const TAIL = { y: 1.0, z: -0.69, rx: 0.17, ry: 0.14, rz: 0.11 };
/** How wide the head's blend into the body is. */
const NECK = 0.22;

/**
 * The black fur's upper edge, one smooth curve all the way round: its height by the direction from
 * the body's axis, high at the sides, dipping well under the chin, and a little lower at the nape.
 */
const COLLAR = { side: 2.76, chin: 0.3, nape: 0.06 };
/**
 * The white oval on the belly: the reach of an ellipsoid that runs back only from depth `z`, so it
 * is an oval from the front, out to the silhouette at its widest, and its edge round the flanks is
 * one smooth curve, with no corners.
 */
const OVAL = { y: 1.29, z: 0.42, rx: 0.985, ry: 0.79, rz: 0.62 };
/** The eye patches: tear drops leaning down and out (see `PATCH` in pandaShape.ts). */
const PATCH = { x: 0.34, y: 3.37, rx: 0.19, ry: 0.3, tilt: 0.68, drop: 0.35 };

const EYE = { x: 0.285, y: 3.41 };
/** The face's size next to the Baby's, for the blush and the mouth's line. */
const SCALE = 0.8;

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

const tail: Field = (x, y, z) => ellipsoid(x, y - TAIL.y, z - TAIL.z, TAIL.rx, TAIL.ry, TAIL.rz);
const torso: Field = (x, y, z) =>
  smin(
    smin(
      smin(
        ellipsoid(x, y - BELLY.y, z - BELLY.z, BELLY.rx, BELLY.ry, BELLY.rz),
        ellipsoid(x, y - POT.y, z - POT.z, POT.rx, POT.ry, POT.rz),
        POT.blend,
      ),
      ellipsoid(x, y - CHEST.y, z - CHEST.z, CHEST.rx, CHEST.ry, CHEST.rz),
      CHEST.blend,
    ),
    tail(x, y, z),
    0.05,
  );

const slopes = [-1, 1].map((side) =>
  roundCone(mirror(side, SLOPE.from), mirror(side, ARM.pivot), SLOPE.r, SLOPE.to),
);
/** The body with its shoulders; the two slopes meet under the chin without a crease. */
const trunk: Field = (x, y, z) =>
  smin(torso(x, y, z), smin(slopes[0]!(x, y, z), slopes[1]!(x, y, z), 0.3), SLOPE.blend);

/** How far down the arm (in its 24 steps) the raised shoulder's slope runs. */
const CREST = 9;

/** The arm on `side` (-1 viewer's left, 1 right): part of the body's skin, bent by its bones. */
function arm(side: number, grips: boolean) {
  const steps = 24;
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
  // The pad turns in toward the thigh at rest, so a raised arm shows it to the viewer. The
  // Legend's right paw is shut round its staff.
  const hand = grips
    ? pandaGrip(wrist, side, ARM.paw)
    : pandaMitten(
        wrist,
        forearm,
        mirror(side, [-Math.sin(PALM_IN), 0, Math.cos(PALM_IN)]),
        ARM.paw,
      );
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
      neck: mirror(side, SLOPE.from),
      neckR: SLOPE.r,
      crest: points[CREST]!,
      crestR: radius(CREST / steps),
    },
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
      out.push({ bone: 10 + side, at, dir, size: hand.wrap ? 0.062 : 0.08 });
  });
  legs.forEach((leg, side) => {
    for (const k of [-1.5, -0.5, 0.5, 1.5]) {
      const x = leg.foot[0] + k * LEG.footRadii[0] * 0.38;
      const y = 0.09;
      // Step back from in front of the foot onto its surface.
      let z = 1.6;
      for (let i = 0; i < 100; i += 1) {
        const d = leg.distance(x, y, z);
        if (d < 0.0005) break;
        z -= Math.max(d, 0.001);
      }
      out.push({ bone: 8 + side, at: [x, y, z], dir: unit([k * 0.12, -0.35, 1]), size: 0.065 });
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
    d = smin(d, snout(x, y, z), 0.14);
    for (const { bound: b, joined } of arms) {
      const [cx, cy, cz] = b.center;
      if (Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - b.reach < d + ARM.rootBlend)
        d = joined(d, x, y, z);
    }
    return d;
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
    // The edges ramp widely; the shader breaks each into fur (`hoofFuzz`).
    const belly = smooth(1.07, 0.94, oval);
    const tuft = smooth(0.04, -0.02, tail(x, y, z));
    const white = Math.max(belly, tuft);
    const below = smooth(-0.05, 0.05, edge - y) * (1 - white) * (1 - snoutAmount);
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
      amount = Math.max(amount, onHead * smooth(1.14, 0.9, out));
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
      smile: { y: 2.92, halfWidth: 0.12, lineHalfWidth: 0.26 },
      blush: { x: 0.57, y: 3.04, radius: 0.17 },
      scale: SCALE,
      grown: true,
    },
    pivots: {
      head: [0, 2.66, 0],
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
    // Its soles face the floor, so only its paws show a pad.
    solePad(p, normal, d, nearest) {
      let pad = 0;
      arms.forEach(({ hand }, side) => {
        const onArm = smooth(0.04, 0, d[ARM_L + side]! - nearest);
        if (onArm > 0) pad = Math.max(pad, onArm * hand.pad(p, normal));
      });
      return pad;
    },
  };
}
