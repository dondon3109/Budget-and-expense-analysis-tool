import {
  ARM_L,
  ARM_R,
  BODY,
  EAR_L,
  EAR_R,
  ELBOW_AT,
  HEAD,
  LEG_L,
  LEG_R,
  PARTS,
  pigSkin,
  SNOUT,
} from "./pigSkin";
import type { PetHatchedStage } from "@zoption/shared";

import { bound, cross, dot, mirror, sub, unit, type Vec3 } from "../sdfMesh";
import { grownFigure } from "./pandaGrown";
import { pandaHand } from "./pandaHand";
import { type PandaShape, SHAPES } from "./pandaStages";
import type { PigMesh, PigModel } from "./pigShape";
import {
  blurAttribute,
  ellipsoid,
  meshNeighbors,
  meshSdf,
  relaxMesh,
  roundCone,
  smax,
  smin,
  smooth,
} from "./sdfMesh";

// The panda's shape: the same soft clay toy as the pig (pigShape.ts), built the same way, with a
// panda's parts. Round cupped ears sit on the head's top corners; a soft white muzzle with a
// rounded black nose sits low on the face; and the black fur (ears, eye patches, arms, legs, and a
// band over the shoulders) is painted with the hooves' sharp cut instead of a hoof. The Baby sits
// with its legs stretched forward, showing round paw pads.
//
// PROTOTYPE: this copies the pig's builder so the two can be tuned apart; once both are approved
// they share one builder.
//
// This file models the young panda (Baby and Juvenile) and meshes every stage; the grown panda's
// shape is modeled in pandaGrown.ts.
//
// Units: the floor is y = 0, the figure faces +z, and the Baby stands about 3 units tall.

export type Field = (x: number, y: number, z: number) => number;

/** `a` followed by `b`. */
function concat(a: Float32Array, b: Float32Array) {
  const out = new Float32Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/** A point on the quadratic Bézier curve from `a` to `c` bent toward `b`, at `t` from 0 to 1. */
function bezier(a: Vec3, b: Vec3, c: Vec3, t: number): Vec3 {
  const u = 1 - t;
  return [
    u * u * a[0] + 2 * u * t * b[0] + t * t * c[0],
    u * u * a[1] + 2 * u * t * b[1] + t * t * c[1],
    u * u * a[2] + 2 * u * t * b[2] + t * t * c[2],
  ];
}

/**
 * An egg: an ellipsoid (centered at the origin) whose front outline is a superellipse of exponent
 * `p` (2 is a plain ellipse, higher is fuller in the corners) while it stays round front to back,
 * and whose width narrows toward the top by `taper` of its radius, so it is widest low down. Its
 * distance is the first-order estimate (value over gradient), close near the surface, which is
 * where the blends and the mesher need it.
 */
function egg(
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  taper: number,
  p: number,
) {
  const s = Math.max(1 - (taper * y) / ry, 0.3);
  const ax = Math.abs(x) / (rx * s);
  const ay = Math.abs(y) / ry;
  const az = Math.abs(z) / (rz * s);
  const m = (ax ** p + ay ** p) ** (1 / p);
  const n = Math.sqrt(m * m + az * az);
  if (m === 0 || n === 0) return (n - 1) * Math.min(rx * s, ry, rz * s);
  const k = m ** (2 - p) / n;
  const gx = (k * ax ** (p - 1)) / (rx * s);
  const gy = (k * ay ** (p - 1)) / ry;
  const gz = az / n / (rz * s);
  return (n - 1) / Math.sqrt(gx * gx + gy * gy + gz * gz);
}

/**
 * The eye patches, in head space: each an oval centered at (`x`, `y`), `rx` by `ry`, its long axis
 * leaning out at the bottom by `tilt` (radians), and `drop` wider at the bottom than the top, so
 * it reads as a panda's tear-drop patch.
 */
const PATCH = { x: 0.44, y: -0.06, rx: 0.25, ry: 0.35, tilt: 0.72, drop: 0.4 };

// The muzzle sits low between the eyes (in head space), soft and round, with the nose on its top.
const SNOUT_UP = -0.27;

/** A panda's model: the pig's, plus what the Legend's outfit is fitted to. */
export interface PandaModel extends PigModel {
  /** Whether it wears the Legend's outfit, and the body and skull fields the outfit is fitted to. */
  outfit: boolean;
  torso: Field;
  skull: Field;
  /** A grown panda's left arm, the one it waves. */
  limb: ArmLimb | null;
  /** Each shoulder (left, right), where the arm starts inside the body. */
  shoulders: readonly Vec3[];
  /** Where the Legend's staff stands up through its right paw's fist (null without the outfit). */
  staff: Vec3 | null;
  /** How much higher the camera stands and aims, in figure units (see `frameUp` on the shapes). */
  frameUp: number;
  /** Whether it is the grown panda (pandaGrown.ts). */
  grown: boolean;
  /** A grown panda's nose, drawn as its own glossy bead over the clay's (center and radii). */
  nose: { at: Vec3; radii: Vec3 } | null;
  /** Its claws: each on a bone (by index), at a tip's surface, pointing `dir`, `size` long. */
  claws: readonly Claw[];
}

export interface Claw {
  bone: number;
  at: Vec3;
  dir: Vec3;
  size: number;
}

/** A stage's parts as modeled, which `buildModel` meshes, colors, and rigs. */
export interface Figure {
  arms: readonly FigureArm[];
  legs: readonly {
    foot: Vec3;
    dir: Vec3;
    distance: Field;
  }[];
  ears: readonly { distance: Field }[];
  /** The body with its shoulders, the skull, the muzzle with the nose, and the nose alone. */
  trunk: Field;
  head: Field;
  snout: Field;
  nose: Field;
  /** The whole figure but any separately meshed arm. */
  distance: Field;
  face: PigModel["face"];
  /** Where the head, ear, snout, and leg bones turn (left, then right). */
  pivots: { head: Vec3; ears: readonly [Vec3, Vec3]; snout: Vec3; legs: readonly [Vec3, Vec3] };
  noseBead: PandaModel["nose"];
  claws: readonly Claw[];
  /**
   * How black (0 to 1) the fur is at surface point `p`, from its distances `d` to the parts, the
   * `nearest` of them, and how far into the muzzle it lies.
   */
  black(p: Vec3, d: Float64Array, nearest: number, snoutAmount: number): number;
  /** How pink a sole's pad is at surface point `p` facing `normal`. */
  solePad(p: Vec3, normal: Vec3, d: Float64Array, nearest: number): number;
  /** How much of a lighter tummy shows at `p` (0 to 1). */
  tummy?(p: Vec3, d: Float64Array, nearest: number): number;
  /**
   * A pig's split hooves: the signed distance across the nearer hoof from its middle, and how much
   * of the split's line shows at `p` (0 to 1). Absent, nothing is split.
   */
  split?(p: Vec3, normal: Vec3, d: Float64Array): readonly [number, number];
}

/** A grown arm's two halves as fields, so it can be measured posed (shoulderMorph.ts). */
export interface ArmLimb {
  /** From the shoulder to the elbow, and on past it. */
  upper: Field;
  fore: Field;
  /** The elbow, and how thick the arm is there. */
  joint: Vec3;
  jointR: number;
  /** The inner end of the shoulder's slope, and a point out on the upper arm it runs to raised. */
  neck: Vec3;
  neckR: number;
  crest: Vec3;
  crestR: number;
  /** What the raised arm is melted onto, if not the torso and the skull. */
  body?: Field;
  /**
   * Model the raised arm as one tapered curve from the shoulder to the wrist, bent softly at the
   * elbow, rather than as its two posed halves with the elbow's round between them. In the rest
   * pose: the elbow bone, the wrist, and how thick the arm is at the root, middle, and wrist.
   */
  tube?: { elbow: Vec3; wrist: Vec3; rootR: number; midR: number; wristR: number };
}

export interface FigureArm {
  limb?: ArmLimb;
  shoulder: Vec3;
  /** The point the arm turns about. */
  pivot: Vec3;
  ball: Field;
  ballR: number;
  elbow: Vec3;
  wrist: Vec3;
  forearm: Vec3;
  hand: ReturnType<typeof pandaHand> | null;
  front: Vec3;
  along(x: number, y: number, z: number): number;
  bound: { center: Vec3; reach: number };
  distance: Field;
  /** The arm as a mesh of its own (a mittened arm's). */
  piece: Field;
}

const models = new Map<PetHatchedStage, PandaModel>();

/** The panda for `stage`, built once per page. */
export function pandaModel(stage: PetHatchedStage): PandaModel {
  let model = models.get(stage);
  if (!model) {
    model = buildModel(SHAPES[stage]);
    models.set(stage, model);
  }
  return model;
}

/** The young panda's parts, on the Baby's plan: a clay toy scaled and posed by its stage. */
function toyFigure(S: PandaShape): Figure {
  const hs = S.headScale;
  /** A field modeled in head space, evaluated at a point of the figure. */
  const inHead =
    (field: Field): Field =>
    (x, y, z) =>
      field(x / hs, (y - S.headY) / hs, z / hs) * hs;
  /** A head-space point placed on the figure. */
  const fromHead = (p: Vec3): Vec3 => [p[0] * hs, S.headY + p[1] * hs, p[2] * hs];

  const torso = (x: number, y: number, z: number) =>
    smax(
      smin(
        egg(x, y - S.bodyY, z - 0.02, S.bodyRx, S.bodyRy, S.bodyRz, S.bodyTaper, S.bodyP),
        ellipsoid(x, y - S.tummyY, z - S.tummyZ, S.tummyRx, S.tummyRy, S.tummyRz),
        S.tummyBlend,
      ),
      0.03 - y,
      0.16,
    );

  /** The skull, in head space. */
  const skull = (x: number, y: number, z: number) =>
    egg(x, y, z, S.headRx, S.headRy, S.headRz, S.headTaper, S.headP);

  /**
   * `p` pushed out from the body until it is at least `gap` off its surface: along the body's
   * normal, its sideways part damped by `restOut` and never up, so an arm on the belly comes off
   * it without widening the figure's outline or lifting into a shrug. A few Newton steps on the
   * body's distance, close to exact near the surface.
   */
  function settle(p: Vec3, gap: number): Vec3 {
    let q: [number, number, number] = [p[0], p[1], p[2]];
    const h = 0.001;
    for (let i = 0; i < 6; i += 1) {
      const d = torso(q[0], q[1], q[2]);
      if (d >= gap - 0.001) break;
      const g = unit([
        torso(q[0] + h, q[1], q[2]) - torso(q[0] - h, q[1], q[2]),
        torso(q[0], q[1] + h, q[2]) - torso(q[0], q[1] - h, q[2]),
        torso(q[0], q[1], q[2] + h) - torso(q[0], q[1], q[2] - h),
      ]);
      const n = unit([g[0] * S.restOut, Math.min(g[1], 0) * 0.25, g[2]]);
      // How far a step along `n` moves the point off the surface, so the step lands on `gap`.
      const rate = Math.max(dot(n, g), 0.3);
      q = [
        q[0] + (n[0] * (gap - d)) / rate,
        q[1] + (n[1] * (gap - d)) / rate,
        q[2] + (n[2] * (gap - d)) / rate,
      ];
    }
    return q;
  }

  /**
   * An arm on `side` (-1 viewer's left, 1 right): a soft round arm that comes out of the body's
   * side under the cheek, bows out along the side as it comes down, and turns in across the belly,
   * tapering a little to a small split hoof that points down and in above the legs. It is one
   * smooth tube along a curve (no elbow corner), and only its shoulder melts into the body: the
   * rest lies against it as a limb of its own, with a crease all along.
   */
  function arm(side: number) {
    const { armR, handR } = S;
    const shoulder = mirror(side, [S.shoulderX, S.shoulderY, S.shoulderZ]);
    const elbow = mirror(side, [S.elbowX, S.elbowY, S.elbowZ]);
    const guide = mirror(side, [S.wristX, S.wristY, S.wristZ]);
    // A mittened arm is a piece of its own seen end on as it rises, so it takes finer steps: at 12
    // the turn between neighboring segments showed as rings of light down the raised arm.
    const steps = S.mitten ? 24 : 12;
    // Thick at the shoulder, tapering evenly to the hand, like a drumstick; a mittened arm eases
    // from its full shoulder to its slim wrist, so it reads as one soft limb.
    const radius = (t: number) =>
      S.mitten ? armR * (1 - (1 - S.wristR) * smooth(0, 1, t)) : armR + (handR - armR) * t;
    // The shoulder stays where it is, melting into the body; the rest settles onto it.
    const settled = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const rise = Math.min(Math.max((t - S.restFrom) / S.restOver, 0), 1);
      const gap = radius(t) * S.armRest * rise * rise * (3 - 2 * rise);
      // The hand turns down at the end, so the hoof continues the forearm instead of hanging off
      // a knuckle.
      const turn = Math.max((t - 0.6) / 0.4, 0) ** 2 * S.handDroop;
      const [px, py, pz] = bezier(shoulder, elbow, guide, t);
      return settle([px, py - turn, pz], gap);
    });
    // Settling moves each point by a different amount, so smooth the line it leaves (ends fixed)
    // or the arm shows a lump at every joint.
    // A mittened arm runs as one smooth curve from its shoulder through its settled upper arm to
    // its settled wrist, so it never bends back in an S where the settling eases off.
    const knee = Math.round(steps * 0.35);
    let points: Vec3[] = S.mitten
      ? settled.map((_, i) => {
          const t = i / steps;
          return bezier(
            settled[0]!,
            bezier(settled[0]!, settled[knee]!, settled[steps]!, 0.5),
            settled[steps]!,
            t,
          );
        })
      : settled;
    for (let pass = 0; pass < 3; pass += 1)
      points = points.map((p, i) => {
        if (i === 0 || i === steps) return p;
        const [a, b] = [points[i - 1]!, points[i + 1]!];
        return [
          (a[0] + 2 * p[0] + b[0]) / 4,
          (a[1] + 2 * p[1] + b[1]) / 4,
          (a[2] + 2 * p[2] + b[2]) / 4,
        ];
      });
    const wrist = points[steps]!;
    // A mittened arm turns about a pivot on its line where it comes out of the body, the center of
    // its round shoulder (`trunk`): turning about the shoulder's own center, the arm always leaves
    // it at the same circle, so a raised arm swings up without stretching or pinching anything.
    let root = 0;
    while (root < steps && torso(...points[root]!) < -0.4 * radius(root / steps)) root += 1;
    const pivot = S.mitten ? points[root]! : shoulder;
    const ballR = radius(root / steps);
    const ball = (x: number, y: number, z: number) =>
      Math.hypot(x - pivot[0], y - pivot[1], z - pivot[2]) - ballR;
    const segments = points
      .slice(1)
      .map((end, i) => roundCone(points[i]!, end, radius(i / steps), radius((i + 1) / steps)));
    // The hoof turns down and in off the forearm, so its tip points onto the belly.
    const forearm = unit(sub(wrist, points[steps - 2]!));
    const dir = unit([forearm[0], forearm[1] - S.hoofDown, forearm[2] - S.hoofBack]);
    const { hoofR, hoofLen } = S;
    const tip: Vec3 = [
      wrist[0] + dir[0] * hoofLen,
      wrist[1] + dir[1] * hoofLen,
      wrist[2] + dir[2] * hoofLen,
    ];
    // The hoof's front.
    const front = unit(cross(cross(dir, [0, 0.4, 1]), dir));
    // A standing panda's paw (pandaHand.ts), its palm turned in from facing forward by `palmIn`,
    // so it faces the body at rest and the viewer once the straight wave has raised the arm.
    const hand = S.mitten
      ? pandaHand(wrist, forearm, mirror(side, [-Math.sin(S.palmIn), 0, Math.cos(S.palmIn)]), armR)
      : null;
    const hoof = hand ? hand.distance : roundCone(wrist, tip, hoofR, hoofR * S.hoofPoint);
    // Narrow enough that the blend fills the wrist without swelling the fingers next to it.
    const pawBlend = S.mitten ? 0.12 : 0.06;
    return {
      shoulder,
      pivot,
      ball,
      ballR,
      elbow: points[Math.round(steps * ELBOW_AT)]!,
      wrist,
      forearm,
      hand,
      front,
      /** How far along the arm (0 at the shoulder, 1 at the wrist and hoof) a point lies. */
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
        [...points, tip, pivot, ...(hand ? [hand.palmAt, ...hand.tips] : [])],
        [
          ...points.map((_, i) => radius(i / steps)),
          hoofR,
          ballR,
          ...(hand ? [hand.palmR, ...hand.tips.map(() => hand.fingerR)] : []),
        ],
      ),
      distance(x: number, y: number, z: number) {
        let d = S.mitten ? ball(x, y, z) : Infinity;
        for (const segment of segments) d = Math.min(d, segment(x, y, z));
        return smin(d, hoof(x, y, z), pawBlend);
      },
      /**
       * A mittened arm as a piece of its own, like a vinyl toy's: a ball at its pivot and the arm
       * below it, meshed apart from the body and sunk into its round shoulder. It turns whole
       * about the shoulder's center, so nothing stretches and the seam round it never moves.
       */
      piece(x: number, y: number, z: number) {
        let d = Infinity;
        for (let i = root; i < steps; i += 1) d = Math.min(d, segments[i]!(x, y, z));
        const top = ball(x, y, z);
        return smin(smin(top, d, 0.2), hoof(x, y, z), pawBlend);
      },
      /**
       * The arm joined to `rest` (the distance to the rest of the figure). Only the top of the
       * upper arm melts in; the rest meets the body in a narrow crease, so it reads as a limb of
       * its own.
       */
      joined(rest: number, x: number, y: number, z: number) {
        let top = Infinity;
        let d = Infinity;
        for (let i = 0; i < steps; i += 1) {
          const segment = segments[i]!(x, y, z);
          if (i < S.melt) top = Math.min(top, segment);
          d = Math.min(d, segment);
        }
        d = smin(d, hoof(x, y, z), pawBlend);
        return smin(smin(rest, top, 0.12), d, 0.04);
      },
    };
  }

  /**
   * A leg on `side`: a short thick stump from the hip, either stretched forward to a flat round
   * sole (sitting) or standing flat on the floor (standing).
   */
  function leg(side: number) {
    const hip = mirror(side, [S.hipX, S.hipY, S.hipZ]);
    const foot = mirror(side, [S.footX, S.footY, S.footZ]);
    const dir = unit(sub(foot, hip));
    const cone = roundCone(hip, foot, S.legR, S.footR);
    const [fx, fy, fz] = foot;
    return {
      foot,
      dir,
      bound: bound([hip, foot], [S.legR, S.footR]),
      distance(x: number, y: number, z: number) {
        if (S.stands) return smax(cone(x, y, z), -y, 0.08);
        const along = (x - fx) * dir[0] + (y - fy) * dir[1] + (z - fz) * dir[2];
        return smax(cone(x, y, z), along - 0.13, 0.1);
      },
    };
  }

  /**
   * An ear on `side`: a round flattened bun sunk into the head's top corner, facing forward and
   * out, with a shallow hollow cupped into its front, like a plush panda's.
   */
  function ear(side: number) {
    const center: Vec3 = [side * S.earX, S.earUp, -0.06];
    const facingOut = unit([side * Math.sin(S.earTurn), Math.sin(S.earTilt), Math.cos(S.earTurn)]);
    const across = unit(cross([0, 1, 0], facingOut));
    const up = cross(facingOut, across);
    const { earR, earThick } = S;
    return {
      bound: { center: fromHead(center), reach: earR * hs * 1.1 },
      distance: inHead((x, y, z) => {
        const p = sub([x, y, z], center);
        const u = dot(p, across);
        const w = dot(p, up);
        const n = dot(p, facingOut);
        const bun = ellipsoid(u, w, n, earR, earR * 0.95, earThick);
        const cup = ellipsoid(
          u,
          w - 0.03,
          n - earThick * 1.15,
          earR * 0.55,
          earR * 0.5,
          earThick * 0.55,
        );
        return smax(bun, -cup, 0.05);
      }),
    };
  }

  /** How far forward the face is at (`x`, `y`) in head space, before the snout is added. */
  function faceDepth(x: number, y: number) {
    let z = 2;
    for (let i = 0; i < 200; i += 1) {
      const d = skull(x, y, z);
      if (d < 0.0005) break;
      z -= Math.max(d, 0.001);
    }
    return z;
  }
  const FACE_Z = faceDepth(0, SNOUT_UP);

  /**
   * The muzzle, in head space: a soft white oval standing out of the lower face, melted in over a
   * wide blend, with a rounded nose on its top front. `nose` alone picks the nose's black.
   */
  const noseHead = (x: number, y: number, z: number) =>
    ellipsoid(x, y - SNOUT_UP - 0.11, z - FACE_Z - 0.09, 0.125, 0.08, 0.07);
  const muzzle = (x: number, y: number, z: number) =>
    ellipsoid(x, y - SNOUT_UP, z - (FACE_Z - 0.1), 0.36, 0.25, 0.22);
  const snout = inHead((x, y, z) => smin(muzzle(x, y, z), noseHead(x, y, z), 0.03));
  const nose = inHead(noseHead);
  const snoutBound = { center: fromHead([0, SNOUT_UP, FACE_Z]), reach: 0.5 * hs };
  const head = inHead(skull);

  const arms = [arm(-1), arm(1)];
  const legs = [leg(-1), leg(1)];

  const ears = [ear(-1), ear(1)];

  /**
   * The body with a round shoulder over each mittened arm's root, melted into the torso. The
   * shoulder is the arm's own top ball, so the arm turns in it like a ball joint in its socket:
   * the two surfaces lie on each other and the arm always leaves the shoulder smoothly.
   */
  function trunk(x: number, y: number, z: number) {
    const t = torso(x, y, z);
    if (!S.mitten) return t;
    const s = Math.min(arms[0]!.ball(x, y, z), arms[1]!.ball(x, y, z));
    return smin(t, s, 0.22);
  }

  /** How far a point is outside a part's bounding sphere, so far points skip its exact distance. */
  const outside = (x: number, y: number, z: number, b: { center: Vec3; reach: number }) =>
    Math.sqrt((x - b.center[0]) ** 2 + (y - b.center[1]) ** 2 + (z - b.center[2]) ** 2) - b.reach;

  /** The whole panda: every part melted together, with the creases a clay toy has between them. */
  function pandaDistance(x: number, y: number, z: number) {
    let d = smin(trunk(x, y, z), head(x, y, z), 0.07);
    for (let side = 0; side < 2; side += 1) {
      if (!S.mitten && outside(x, y, z, arms[side]!.bound) < d + 0.12)
        d = arms[side]!.joined(d, x, y, z);
      if (outside(x, y, z, legs[side]!.bound) < d + 0.14)
        d = smin(d, legs[side]!.distance(x, y, z), 0.06);
      if (outside(x, y, z, ears[side]!.bound) < d + 0.12)
        d = smin(d, ears[side]!.distance(x, y, z), 0.06);
    }
    if (outside(x, y, z, snoutBound) < d + 0.12) {
      d = smin(d, snout(x, y, z), 0.12);
    }
    return d;
  }

  const face = {
    eye: { x: 0.4 * hs, y: S.headY + 0.03 * hs },
    // The closed smile is a wide line, about 1.7 times the nose's width.
    smile: {
      y: S.headY + (SNOUT_UP - 0.1) * hs,
      halfWidth: 0.09 * hs,
      lineHalfWidth: 1.65 * 0.125 * hs,
    },
    blush: { x: 0.7 * hs, y: S.headY - 0.36 * hs, radius: 0.2 * hs },
    scale: hs,
  };

  /**
   * The black fur: the ears, arms, and legs whole, up to their crease with the head or the body; a
   * tear-shaped patch round each eye, leaning out at the bottom; and a saddle over the back of the
   * shoulders joining the arms.
   */
  function black([x, y, z]: Vec3, d: Float64Array, nearest: number, snoutAmount: number) {
    let amount = 0;
    for (const part of [EAR_L, EAR_R, ARM_L, ARM_R, LEG_L, LEG_R])
      amount = Math.max(amount, smooth(0.04, 0, d[part]! - nearest));
    const onHead = smooth(0.04, 0, d[HEAD]! - nearest) * (1 - snoutAmount);
    if (onHead > 0 && z > 0) {
      const hx = Math.abs(x) / hs - PATCH.x;
      const hy = (y - S.headY) / hs - PATCH.y;
      const [c, s] = [Math.cos(PATCH.tilt), Math.sin(PATCH.tilt)];
      const along = -hx * s + hy * c;
      const across = (hx * c + hy * s) / (1 - PATCH.drop * (along / PATCH.ry));
      const r = Math.hypot(across / PATCH.rx, along / PATCH.ry);
      amount = Math.max(amount, onHead * smooth(1.12, 0.88, r));
    }
    const onBody = smooth(0.04, 0, d[BODY]! - nearest);
    // The band's lower edge sweeps down at the sides into the arms and arches up toward the
    // spine, so it reads as a saddle over the shoulders rather than a belt.
    const sideways = Math.min(Math.abs(x) / S.bodyRx, 1);
    const lower = S.shoulderY + 0.04 - S.saddleDrop * sideways * sideways;
    // Its front edge runs diagonally down and back from the shoulder, like a vest's armhole.
    // It stops behind the shoulder's top, or a sliver of it shows past the arm under the chin.
    const front = Math.min(0.05 + 0.7 * (y - S.shoulderY + 0.25), 0.1);
    let band = smooth(-0.05, 0.05, y - lower) * smooth(0.06, -0.06, z - front) * onBody;
    // A mittened panda's band also crosses the chest as a yoke, its lower edge sweeping down from
    // under the chin to each shoulder, so both arms grow out of one black band.
    if (S.mitten) {
      const edge = S.shoulderY + S.yokeTop - S.yokeDrop * sideways * sideways;
      band = Math.max(band, onBody * smooth(-0.03, 0.03, y - edge));
    }
    amount = Math.max(amount, band);
    // Each mittened arm's round shoulder is black all over, so the arm turning in it never
    // shows its seam against white fur.
    if (S.mitten)
      for (const arm of arms)
        amount = Math.max(amount, onBody * smooth(0.07, 0.03, arm.ball(x, y, z)));
    return amount;
  }

  /** A pink pad on each sole, cut out of the black. */
  function solePad(p: Vec3, normal: Vec3, d: Float64Array, nearest: number) {
    let pad = 0;
    legs.forEach((foot, side) => {
      const onLeg = smooth(0.04, 0, d[LEG_L + side]! - nearest);
      const end = smooth(0.06, 0.1, dot(sub(p, foot.foot), foot.dir));
      pad = Math.max(pad, onLeg * end * smooth(0.72, 0.9, dot(normal, foot.dir)));
    });
    return pad;
  }

  return {
    arms,
    legs,
    ears,
    trunk,
    head,
    snout,
    nose,
    distance: pandaDistance,
    face,
    pivots: {
      head: fromHead([0, -0.65, 0]),
      ears: [fromHead([-S.earX, S.earUp, 0]), fromHead([S.earX, S.earUp, 0])],
      snout: fromHead([0, SNOUT_UP, 0.95]),
      legs: [
        [-S.hipX, S.hipY, S.hipZ],
        [S.hipX, S.hipY, S.hipZ],
      ],
    },
    noseBead: null,
    claws: [],
    black,
    solePad,
  };
}

/** Meshes, colors, and rigs a stage's figure. The grown pig is built here too (pigGrown.ts). */
export function buildModel(
  S: PandaShape,
  figure: Figure = S.grown ? grownFigure(S) : toyFigure(S),
): PandaModel {
  const { arms, legs, ears, face } = figure;

  /** Each part's own distance at a point, by part index. */
  function partDistances(x: number, y: number, z: number, out: Float64Array) {
    out[BODY] = figure.trunk(x, y, z);
    out[HEAD] = figure.head(x, y, z);
    out[EAR_L] = ears[0]!.distance(x, y, z);
    out[EAR_R] = ears[1]!.distance(x, y, z);
    out[SNOUT] = figure.snout(x, y, z);
    out[ARM_L] = arms[0]!.distance(x, y, z);
    out[ARM_R] = arms[1]!.distance(x, y, z);
    out[LEG_L] = legs[0]!.distance(x, y, z);
    out[LEG_R] = legs[1]!.distance(x, y, z);
  }

  let cached: PigMesh | null = null;

  /**
   * Meshes the panda and skins it: each vertex follows the bones of the parts it is closest to,
   * blended across the creases so a bend stays soft.
   */
  function mesh(): PigMesh {
    if (cached) return cached;
    // A separate arm is meshed finer, so its paw's small fingers come out round instead of stepped.
    const ARM_CELL = 0.014;
    const mesh = meshSdf(
      figure.distance,
      [-S.box[0], -0.1, -S.box[1]],
      [S.box[0], S.top, S.box[2]],
      S.cell,
    );
    // A young mittened panda's arms are meshes of their own, turned whole in their sockets; the
    // grown panda's are one skin with its body (`figure.distance`), bent at a blended shoulder.
    const separate = S.mitten > 0 && !S.grown;
    // Which piece each vertex is on: -1 the body, or the arm on that side (`piece`).
    let pieces = new Int8Array(mesh.positions.length / 3).fill(-1);
    if (separate)
      arms.forEach((arm, side) => {
        const { center: c, reach } = arm.bound;
        const lo: Vec3 = [c[0] - reach - 0.05, c[1] - reach - 0.05, c[2] - reach - 0.05];
        const hi: Vec3 = [c[0] + reach + 0.05, c[1] + reach + 0.05, c[2] + reach + 0.05];
        const part = meshSdf((x, y, z) => arm.piece(x, y, z), lo, hi, ARM_CELL);
        const offset = mesh.positions.length / 3;
        mesh.positions = concat(mesh.positions, part.positions);
        mesh.normals = concat(mesh.normals, part.normals);
        mesh.indices = Uint32Array.from([...mesh.indices, ...part.indices.map((i) => i + offset)]);
        pieces = Int8Array.from([
          ...pieces,
          ...new Int8Array(part.positions.length / 3).fill(side),
        ]);
      });
    const count = mesh.positions.length / 3;
    // Soften the shading a little everywhere but the muzzle, whose exact normals keep the nose
    // crisp. More passes than this blur the creases and the body loses its form.
    const neighbors = meshNeighbors(mesh.indices, count);
    const exactNormals = mesh.normals.slice();
    relaxMesh(mesh, neighbors, 3, 2);
    const skin = pigSkin(count, arms, S);
    const regions = new Float32Array(count * 3);
    const field = new Float32Array(count);
    const hoofs = new Float32Array(count * 3);
    const tummy = figure.tummy ? new Float32Array(count) : undefined;
    const creases = new Float32Array(count * 3);
    const d = new Float64Array(PARTS);
    const real = new Float64Array(PARTS);
    const order = Array.from({ length: PARTS }, (_, i) => i);
    for (let v = 0; v < count; v += 1) {
      const x = mesh.positions[v * 3]!;
      const y = mesh.positions[v * 3 + 1]!;
      const z = mesh.positions[v * 3 + 2]!;
      partDistances(x, y, z, d);
      // The creases (below) see every part, so a separate arm still shades the body it rests on.
      real.set(d);
      // Except where the arm hangs clear below its ball: a shadow baked there would stay on the
      // belly when the arm rises, and the belly's on the arm's underside would show as a dark line
      // under the raised arm.
      if (separate && pieces[v]! < 0)
        for (let side = 0; side < 2; side += 1) {
          const [px, py, pz] = arms[side]!.pivot;
          if (Math.hypot(x - px, y - py, z - pz) > arms[side]!.ballR + 0.06)
            real[ARM_L + side] = 1e9;
        }
      if (separate && pieces[v]! >= 0) {
        const [px, py, pz] = arms[pieces[v]!]!.pivot;
        if (Math.hypot(x - px, y - py, z - pz) > arms[pieces[v]!]!.ballR + 0.06) real[BODY] = 1e9;
      }
      // A separate arm's vertices belong to it alone, and the body's to everything but the arms.
      if (separate)
        for (let part = 0; part < PARTS; part += 1) {
          const isArm = part === ARM_L || part === ARM_R;
          if (pieces[v]! < 0 ? isArm : part !== ARM_L + pieces[v]!) d[part] = 1e9;
        }
      const nearest = Math.min(...d);

      // Skin (`pigSkin`), from the parts sorted nearest first.
      order.sort((a, b) => d[a]! - d[b]!);
      skin.weigh(v, x, y, z, d, order, nearest);

      // The crease between the two nearest parts (an arm or a leg and the body, an ear and the
      // head, the head and the body). The pair is ordered by part, so the difference keeps its
      // sign across the seam and changes about linearly through 0 on it. In a blend of width k
      // both distances are k / 4 on the seam, so the narrow creases (0.04 to 0.07) are told from
      // the wide shoulder blend (0.12). The snout stands proud of the face with no crease, so it
      // gets none.
      const [first, second] = separate ? order.slice().sort((p, q) => real[p]! - real[q]!) : order;
      const a = Math.min(first!, second!);
      const b = Math.max(first!, second!);
      creases[v * 3] = real[a]! - real[b]!;
      creases[v * 3 + 1] = b === SNOUT ? 0 : smooth(0.028, 0.02, (real[a]! + real[b]!) / 2);
      // A grown panda's arms leave its shoulders with no fold line: a shadow baked between them
      // would show as a seam, and stay on the body when an arm rises.
      if (S.grown && (b === ARM_L || b === ARM_R)) creases[v * 3 + 1] = 0;

      // Colors: the muzzle where it stands out of the face, keeping its exact normals, the nose,
      // the black fur, pink paw pads, and a soft blush on each cheek.
      const snoutAmount = smooth(-0.015, 0.015, Math.min(d[HEAD]!, d[BODY]!) - d[SNOUT]!);
      if (snoutAmount > 0) {
        const n = [0, 1, 2].map(
          (c) =>
            mesh.normals[v * 3 + c]! +
            (exactNormals[v * 3 + c]! - mesh.normals[v * 3 + c]!) * snoutAmount,
        );
        const length = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
        for (let c = 0; c < 3; c += 1) mesh.normals[v * 3 + c] = n[c]! / length;
      }
      // The black fur, painted with the hooves' sharp cut (the shader cuts this field at 0.5);
      // each patch ramps up over a few vertices across its edge so it cuts cleanly.
      const normal: Vec3 = [
        mesh.normals[v * 3]!,
        mesh.normals[v * 3 + 1]!,
        mesh.normals[v * 3 + 2]!,
      ];
      let black = figure.black([x, y, z], d, nearest, snoutAmount);
      let pad = figure.solePad([x, y, z], normal, d, nearest);
      // And on a standing panda's paws, a pad on the palm and a bean on each finger.
      const hand = pieces[v]! >= 0 ? arms[pieces[v]!]!.hand : null;
      if (hand) pad = Math.max(pad, hand.pad([x, y, z], normal));
      black *= 1 - pad;
      const inNose = smooth(0.02, 0.004, figure.nose(x, y, z));
      const { x: bx, y: by, radius } = face.blush;
      const cheek = Math.min(Math.hypot(Math.abs(x) - bx, y - by) / radius, 1);
      const blush =
        z > 0.2 * face.scale
          ? (1 - cheek * cheek) ** 2 * (1 - snoutAmount) * (x < 0 ? (face.blush.shade ?? 1) : 1)
          : 0;
      if (tummy) tummy[v] = figure.tummy!([x, y, z], d, nearest);
      regions.set([snoutAmount, inNose, Math.max(blush, pad)], v * 3);
      field[v] = black;
      if (figure.split) hoofs.set(figure.split([x, y, z], normal, d), v * 3 + 1);
    }
    // Two light passes smooth out the grid's small steps without moving the 0.5 level.
    for (let pass = 0; pass < 2; pass += 1) blurAttribute(field, 1, neighbors, 0.5);
    for (let v = 0; v < count; v += 1) hoofs[v * 3] = field[v]!;
    // A crease's shadow reaches further than the narrow band where its line shows, so its strength
    // spreads a few vertices out from the seam, a little weaker with each step (which also fades
    // the shadow out along the seam where it reaches the shoulder).
    const shade = new Float32Array(count);
    for (let v = 0; v < count; v += 1) shade[v] = creases[v * 3 + 1]!;
    for (let pass = 0; pass < 5; pass += 1) {
      const next = shade.slice();
      for (let v = 0; v < count; v += 1)
        for (let n = neighbors.start[v]!; n < neighbors.start[v + 1]!; n += 1)
          next[v] = Math.max(next[v]!, shade[neighbors.list[n]!]! * 0.9);
      shade.set(next);
    }
    for (let v = 0; v < count; v += 1) creases[v * 3 + 2] = shade[v]!;
    // A grown panda's one skin hinges at each shoulder, its underarm in two steps..
    if (S.grown) {
      skin.hingeShoulders(
        mesh.positions,
        arms.map(({ wrist }) => wrist),
        (side, x, y, z) => figure.trunk(x, y, z) - arms[side]!.distance(x, y, z),
      );
      skin.halveShoulders();
    }
    cached = {
      ...mesh,
      skinIndex: skin.index,
      skinWeight: skin.weight,
      regions,
      tummy,
      hoofs,
      creases,
    };
    return cached;
  }

  function onSurface(x: number, y: number): { point: Vec3; normal: Vec3 } {
    let z = 2;
    for (let i = 0; i < 200; i += 1) {
      const d = figure.distance(x, y, z);
      if (d < 0.0005) break;
      z -= Math.max(d, 0.001);
    }
    const h = 0.002;
    const field = figure.distance;
    const normal = unit([
      field(x + h, y, z) - field(x - h, y, z),
      field(x, y + h, z) - field(x, y - h, z),
      field(x, y, z + h) - field(x, y, z - h),
    ]);
    return { point: [x, y, z], normal };
  }

  return {
    bones: [
      { name: "root", parent: -1, at: [0, 0, 0] },
      { name: "body", parent: 0, at: [0, 0, 0] },
      { name: "head", parent: 0, at: figure.pivots.head },
      { name: "earL", parent: 2, at: figure.pivots.ears[0] },
      { name: "earR", parent: 2, at: figure.pivots.ears[1] },
      { name: "snout", parent: 2, at: figure.pivots.snout },
      { name: "armL", parent: 0, at: arms[0]!.pivot },
      { name: "armR", parent: 0, at: arms[1]!.pivot },
      { name: "legL", parent: 0, at: figure.pivots.legs[0] },
      { name: "legR", parent: 0, at: figure.pivots.legs[1] },
      { name: "foreL", parent: 6, at: arms[0]!.elbow },
      { name: "foreR", parent: 7, at: arms[1]!.elbow },
      ...(S.grown
        ? [
            { name: "halfL", parent: 0, at: arms[0]!.pivot },
            { name: "halfR", parent: 0, at: arms[1]!.pivot },
          ]
        : []),
    ],
    face,
    waves: S.waves,
    oneHand: S.oneHand,
    breath: S.breath,
    headBob: S.headBob,
    shoulders: arms.map(({ shoulder }) => shoulder),
    staff: arms[1]!.hand?.staff ?? null,
    frameUp: S.frameUp,
    grown: S.grown,
    nose: figure.noseBead,
    claws: figure.claws,
    straightWave: S.mitten > 0,
    straightPose: {
      lift: S.waveLift,
      curl: S.waveCurl,
      reach: S.waveReach,
      twist: S.waveTwist,
      ahead: S.waveAhead,
      live: S.waveLive ?? undefined,
      bodyLean: S.waveBodyLean,
    },
    hands: arms.map(({ wrist, front, hand }) => ({ wrist, front, palm: hand?.palm ?? front })),
    outfit: S.outfit,
    torso: figure.trunk,
    skull: figure.head,
    limb: figure.arms[0]!.limb ?? null,
    view: S.view,
    shadow: S.shadow,
    mesh,
    onSurface,
  };
}
