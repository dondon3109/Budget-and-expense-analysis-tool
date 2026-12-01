import type { PetHatchedStage } from "@zoption/shared";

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
import {
  blurAttribute,
  ellipsoid,
  joinMeshes,
  meshNeighbors,
  meshSdf,
  meshSdfAround,
  relaxMesh,
  roundCone,
  smax,
  smin,
  smooth,
  type SdfMesh,
} from "./sdfMesh";

// The pig's shape as one signed distance field, modeled on a soft clay toy figure: a big round
// head with full cheeks on a chubby round body, ears that rise from the top corners and flop
// forward, little arms resting on the belly ending in split hooves, stubby legs, and a short snout
// with deep nostrils. The Baby sits with its legs stretched forward showing round soles; the
// Juvenile is the same toy a little older, standing on its legs, and the Adult older again, taller
// on longer legs. Every part melts into its
// neighbor (`smin`), so the figure is one seamless piece with soft creases, like the toy; the Baby's
// arms melt in only at the shoulder, and a standing pig's are jointed pieces of their own.
//
// Units: the floor is y = 0, the figure faces +z, and the Baby stands about 3 units tall.

type Vec3 = readonly [number, number, number];
export type Field = (x: number, y: number, z: number) => number;

/** The stages that draw as the 3D pig. */
export type PigStage = PetHatchedStage;

const sub = (a: Vec3, b: Vec3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
};
const mirror = (side: number, p: Vec3): Vec3 => [p[0] * side, p[1], p[2]];
// A distance standing in for "not this part": far enough to carry no weight, finite so sums stay numbers.
const FAR = 1e3;

/**
 * The Baby's proportions, fitted to the reference toy's photo (its outline and where its features
 * sit). Lengths are in figure units; `p` is a superellipse exponent (2 is a plain ellipse).
 */
const BABY = {
  headY: 2.01,
  headRx: 1.14,
  headRy: 0.92,
  headRz: 0.92,
  headTaper: 0.21,
  headP: 2.2,
  // The head and everything on it (ears, snout, eyes, mouth, blush) is modeled at the Baby's size
  // around the head's middle (head space); an older pig's is scaled by `headScale` around `headY`.
  headScale: 1,
  bodyY: 0.705,
  bodyRx: 0.95,
  bodyRy: 1.11,
  bodyRz: 1.0,
  bodyTaper: 0.12,
  bodyP: 2,
  // A round tummy swelling out of the belly's front between the arms, melted in over a wide blend.
  tummyY: 0.66,
  tummyZ: 0.58,
  tummyRx: 0.65,
  tummyRy: 0.55,
  tummyRz: 0.6,
  tummyBlend: 0.3,
  // Each arm follows a curve from the shoulder, sunk into the body's side under the cheek (so its
  // top never rises toward the neck in a shrug), bowed out toward the elbow point (which it does
  // not reach) so it hugs the side, to the wrist on the belly. It tapers only gently from `armR`
  // to `handR` (a fat shoulder over a thin hand reads as muscle), and its last stretch drops by
  // `handDroop` so the hand turns down into the hoof.
  shoulderX: 0.55,
  shoulderY: 0.98,
  shoulderZ: 0.3,
  elbowX: 1.05,
  elbowY: 0.72,
  elbowZ: 0.55,
  wristX: 0.36,
  wristY: 0.9,
  wristZ: 0.98,
  armR: 0.26,
  handR: 0.15,
  handDroop: 0.12,
  // Below the shoulder, how far each arm's center line sits off the body, as a share of its radius,
  // so the arm rests on the belly with most of its round showing instead of sinking into it (or,
  // past 1, hangs just clear of it). `restOut` is how much of that push may go sideways rather
  // than forward: a little, so an arm on the belly comes forward off it without widening the
  // outline; all of it for an arm hanging at the side.
  armRest: 0.6,
  restOut: 0.25,
  // How far down the arm (0 at the shoulder, 1 at the wrist) it starts to settle onto that rest,
  // and over how much of its length.
  restFrom: 0.2,
  restOver: 0.5,
  // How many of the arm's segments, from the shoulder, melt into the body, and over how wide a blend.
  melt: 3,
  meltBlend: 0.12,
  // Whether a tap waves the arms (only arms hanging clear of the body can). A waving arm is meshed
  // and skinned apart from the body, like a jointed toy's, and turns about the center of the ball
  // at its root, so the ball turns in place in its cup and no skin stretches.
  waves: false,
  // Where the skin blends from the upper arm to the forearm: from and to, as a share of the arm's
  // length past the elbow (negative is before it). A waving arm's forearm wags, and a thick arm
  // needs a wide blend there, or the inside of its elbow crumples.
  elbowBlend: [-0.12, 0.12] as readonly [number, number],
  // The hoof: a cone `hoofR` thick reaching `hoofLen` from the wrist and narrowing to `hoofPoint`
  // of that, turned down by `hoofDown` and back toward the belly by `hoofBack` from the forearm's
  // line, so it continues the hand to a point. Its color starts `hoofStart` past the wrist along
  // the forearm, so the whole end of the hand is brown.
  hoofR: 0.125,
  hoofLen: 0.22,
  hoofDown: 0.15,
  hoofStart: -0.02,
  hoofPoint: 0.3,
  hoofBack: 0.1,
  // A standing pig's arm instead ends in a round mitten: the arm narrows from `armR` to `handR` at
  // the wrist and swells again to `pawR` over its last `pawLen` (0: no mitten, the Baby's taper).
  pawR: 0,
  pawLen: 0.3,
  // How far out (sideways) a mitten arm bows at its middle, off the straight shoulder-to-paw line.
  armBow: 0.04,
  // A waving arm is its own piece ending in a ball round its pivot, `ballR` times the arm's radius,
  // set in a cup the torso swells into: a sphere `cup` radii smaller on that center, `shoulderBlend`.
  ballR: 1,
  cup: 0.15,
  shoulderBlend: 0.24,
  // Each leg runs from its hip to its foot, `legR` thick at the hip and `footR` at the foot. A
  // sitting pig's legs stretch forward and end in a flat round sole facing front; a standing pig's
  // stand on the floor, each foot a trotter (hoof-colored below `trotter`, split down the front).
  stands: false,
  hipX: 0.72,
  hipY: 0.34,
  hipZ: 0.2,
  footX: 0.74,
  footY: 0.33,
  footZ: 0.94,
  legR: 0.38,
  footR: 0.28,
  trotter: 0,
  // Each ear (in head space, before scaling by `earScale`) rises from its root at (`earX`,
  // `earUp`): a base plate up to its fold, then a flap from the fold over, forward, and out to its
  // tip. `earR` is half the ear's width, the flap narrowing to `earTipR` at its tip, and
  // `earThick` is how thick it is for its width.
  earX: 0.72,
  earUp: 0.25,
  earScale: 0.92,
  earFoldX: 0.1,
  earFoldY: 0.45,
  earFoldZ: -0.1,
  earTipX: 0.27,
  earTipY: 0.3,
  earTipZ: 0.7,
  earR: 0.33,
  earTipR: 0.2,
  earThick: 0.55,
  // The top of the box the shape is meshed in, just above the ears.
  top: 3.15,
  // How far back the camera stands, as a share of the Baby's view, so the figure fits the canvas,
  // and the soft floor shadow's width, depth, and how far forward it sits.
  view: 1,
  shadow: [3.4, 1.9, 0.25] as Vec3,
  // Whether it wears the Legend's outfit (pigOutfit.ts).
  outfit: false,
};

type PigShape = typeof BABY;

/**
 * The Juvenile: the same toy a little older, after the SVG figure's proportions. It stands on its
 * legs, its body taller and a little slimmer, its head (and with it the eyes) a little smaller for
 * its body, and the whole figure a little taller than the Baby.
 */
const JUVENILE: PigShape = {
  ...BABY,
  headY: 2.5,
  headScale: 0.92,
  bodyY: 1.22,
  bodyRy: 1.05,
  bodyRz: 0.88,
  bodyTaper: 0.2,
  tummyY: 1.02,
  tummyZ: 0.5,
  tummyRy: 0.6,
  // Each shoulder's ball sits about half sunk into the body's side.
  shoulderX: 0.88,
  shoulderY: 1.56,
  shoulderZ: 0.36,
  elbowX: 0.92,
  elbowY: 1.3,
  elbowZ: 0.4,
  wristX: 1.04,
  wristY: 1.1,
  wristZ: 0.44,
  armR: 0.22,
  handR: 0.165,
  pawR: 0.18,
  handDroop: 0,
  // Short straight arms hang clear of the body to a round hoofless paw, its tip coral past `hoofStart`.
  hoofLen: 0,
  hoofStart: 0.08,
  armRest: 1.25,
  restOut: 0.9,
  restFrom: 0,
  restOver: 0.9,
  waves: true,
  elbowBlend: [-0.25, 0.25],
  stands: true,
  hipX: 0.42,
  hipY: 0.55,
  hipZ: 0.0,
  footX: 0.47,
  footY: 0.28,
  footZ: 0.12,
  legR: 0.36,
  footR: 0.32,
  trotter: 0.17,
  top: 3.5,
  view: 1.04,
  shadow: [2.6, 1.4, 0.15],
};

/**
 * The Adult: the Juvenile grown up, after the SVG figure's proportions. It stands taller on longer
 * legs, its body fuller and deeper through the belly, and its head (and with it the eyes) smaller
 * again for its body, so it reads as the same pig with less of a baby face.
 */
const ADULT: PigShape = {
  ...JUVENILE,
  headY: 2.98,
  headScale: 0.86,
  bodyY: 1.6,
  bodyRx: 0.97,
  bodyRy: 1.08,
  bodyRz: 0.95,
  bodyTaper: 0.22,
  tummyY: 1.4,
  tummyZ: 0.56,
  tummyRx: 0.7,
  tummyRy: 0.68,
  shoulderX: 0.95,
  shoulderY: 2.0,
  elbowX: 0.98,
  elbowY: 1.66,
  elbowZ: 0.42,
  wristX: 1.13,
  wristY: 1.42,
  wristZ: 0.46,
  armR: 0.24,
  handR: 0.18,
  pawR: 0.195,
  hipX: 0.45,
  hipY: 0.78,
  footX: 0.5,
  footY: 0.3,
  footZ: 0.14,
  legR: 0.38,
  footR: 0.34,
  trotter: 0.18,
  top: 3.95,
  view: 1.16,
  shadow: [2.8, 1.5, 0.15],
};

/** The Legend: the Adult in its outfit, framed taller for the top hat. */
const LEGEND: PigShape = { ...ADULT, outfit: true, view: 1.2 };

const SHAPES: Record<PigStage, PigShape> = {
  baby: BABY,
  juvenile: JUVENILE,
  adult: ADULT,
  legend: LEGEND,
};

/**
 * A flat, tapered petal from `a` to `b`: a round cone squashed along `normal` to `thickness` of its
 * width, for the ears. Returns a distance bound (the squash only shrinks distances).
 */
function petal(a: Vec3, b: Vec3, r1: number, r2: number, normal: Vec3, thickness: number) {
  const axis = sub(b, a);
  // Keep the squash axis square to the petal's length so the cone stays straight.
  const n = unit(sub(normal, scaled(axis, dot(normal, axis) / dot(axis, axis))));
  const cone = roundCone(a, b, r1, r2);
  const stretch = 1 / thickness;
  return (x: number, y: number, z: number) => {
    const along = (x - a[0]) * n[0] + (y - a[1]) * n[1] + (z - a[2]) * n[2];
    const extra = along * (stretch - 1);
    return cone(x + n[0] * extra, y + n[1] * extra, z + n[2] * extra) / stretch;
  };
}

function scaled(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

/** The smoothstep ease from 0 to 1 over `t` in 0..1. */
function smoothstep01(t: number) {
  return t * t * (3 - 2 * t);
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

/** A sphere holding every ball (`points` with their `radii`), so far points skip a part's field. */
function bound(points: Vec3[], radii: number[]) {
  const lo = [0, 1, 2].map((c) => Math.min(...points.map((p) => p[c]!)));
  const hi = [0, 1, 2].map((c) => Math.max(...points.map((p) => p[c]!)));
  const center: Vec3 = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2];
  const reach = Math.max(...points.map((p, i) => Math.hypot(...sub(p, center)) + radii[i]!));
  return { center, reach };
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

// The snout sits low between the eyes (in head space), its back sunk into the face and its front
// standing proud.
const SNOUT_UP = -0.17;

/** The meshed pig with its skin and the per-vertex regions its colors come from. */
export interface PigMesh extends SdfMesh {
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  /** Per vertex: snout, nostril, and blush amounts, each 0 to 1. */
  regions: Float32Array;
  /**
   * Per vertex: the hoof field, which crosses 0.5 at the edge of each hoof cap and sole; the
   * signed distance across the nearer hoof from its middle; and how much of the toes' split line
   * shows there (0 to 1, only down the hoof's front). The material cuts the hoof color sharply at
   * the field's 0.5 level and draws the split where the distance across is under its width; both
   * values change linearly or smoothly between vertices, so those edges stay crisp instead of
   * fading across the triangles.
   */
  hoofs: Float32Array;
  /**
   * Per vertex: the difference between the distances to the two nearest parts: 0 on the seam
   * between them, changing about linearly across it, negative on the part the other presses into
   * (the body under an arm, leg, or chin, the head under an ear). Then how strongly that crease's
   * line shows there: 1 along a narrow crease, fading to 0 where a part melts in over a wide
   * blend, such as the shoulder. Then the same spread a few vertices out, for the crease's shadow.
   */
  creases: Float32Array;
}

/** One stage's pig: its rig, where its face sits, its mesh, and how the scene frames it. */
export interface PigModel {
  /** The rig: each bone's pivot and parent, in the order of the skin indices. */
  bones: ReadonlyArray<{ name: string; parent: number; at: Vec3 }>;
  /** Where the face details sit on the head in its rest position, and the head's scale. */
  face: {
    eye: { x: number; y: number };
    smile: { y: number; halfWidth: number };
    blush: { x: number; y: number; radius: number };
    scale: number;
  };
  /** Whether a tap waves the arms (only arms that hang clear of the body can). */
  waves: boolean;
  /**
   * Whether a waving arm rises straight from the shoulder, its elbow kept at its rest bend (a
   * mittened panda's soft limb), rather than folding its forearm over the other way.
   */
  straightWave?: boolean;
  /** Each forearm's wrist (left, right) and which way its hoof's front (the toe split) faces. */
  hands: readonly { wrist: Vec3; front: Vec3 }[];
  /** Whether it wears the Legend's outfit, and the body and skull fields the outfit is fitted to. */
  outfit: boolean;
  torso: Field;
  skull: Field;
  /** The camera's distance as a share of the Baby's view, and the floor shadow's size and place. */
  view: number;
  shadow: Vec3;
  /** Meshes the pig once per page (it is the same shape in every color) and skins it. */
  mesh(): PigMesh;
  /**
   * The point on the pig's surface straight in front of (`x`, `y`) and the surface normal there,
   * for placing the eyes and the mouth on the face.
   */
  onSurface(x: number, y: number): { point: Vec3; normal: Vec3 };
}

const models = new Map<PigStage, PigModel>();

/** The pig for `stage`, built once per page. */
export function pigModel(stage: PigStage): PigModel {
  let model = models.get(stage);
  if (!model) {
    model = buildModel(SHAPES[stage]);
    models.set(stage, model);
  }
  return model;
}

function buildModel(S: PigShape): PigModel {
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
    const steps = S.pawR ? 16 : 12;
    // Thick at the shoulder, tapering evenly to the hand, like a drumstick. A mitten arm tapers to
    // the wrist the same way and swells again into the round paw, with no corner anywhere.
    const radius = (t: number) => {
      if (!S.pawR) return armR + (handR - armR) * t;
      const neck = 1 - S.pawLen;
      const taper = Math.min(t / neck, 1);
      const swell = smoothstep01(Math.max((t - neck) / S.pawLen, 0));
      return armR + (handR - armR) * taper + (S.pawR - handR) * Math.sin((swell * Math.PI) / 2);
    };
    // A mitten arm hangs free: one straight, slightly bowed line from the shoulder to the paw,
    // which settles just clear of the body, so it bends nowhere along its length.
    const paw = S.pawR ? settle(guide, radius(1) * S.armRest) : guide;
    const middle: Vec3 = [
      (shoulder[0] + paw[0]) / 2 + side * S.armBow,
      (shoulder[1] + paw[1]) / 2,
      (shoulder[2] + paw[2]) / 2,
    ];
    let points: Vec3[] = Array.from({ length: steps + 1 }, (_, i) =>
      bezier(shoulder, middle, paw, i / steps),
    );
    if (!S.pawR) {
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
      points = settled;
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
    }
    const wrist = points[steps]!;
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
    // A mitten's paw has no hoof cone (`hoofLen` 0), just the round end of the arm.
    const hoof = hoofLen ? roundCone(wrist, tip, hoofR, hoofR * S.hoofPoint) : () => Infinity;
    // The hoof's front, and the line across it where the two toes split (painted, see `mesh`).
    const front = unit(cross(cross(dir, [0, 0.4, 1]), dir));
    const across = unit(cross(dir, front));
    const ballR = armR * S.ballR;
    const [sx, sy, sz] = shoulder;
    const ball = (x: number, y: number, z: number) =>
      Math.sqrt((x - sx) ** 2 + (y - sy) ** 2 + (z - sz) ** 2) - ballR;
    return {
      shoulder,
      elbow: points[Math.round(steps * ELBOW_AT)]!,
      wrist,
      forearm,
      front,
      across,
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
        [...points, tip],
        [...points.map((_, i) => (i === 0 && S.waves ? ballR : radius(i / steps))), hoofR],
      ),
      ball,
      distance(x: number, y: number, z: number) {
        let d = Infinity;
        for (const segment of segments) d = Math.min(d, segment(x, y, z));
        d = smin(d, hoof(x, y, z), 0.06);
        return S.waves ? smin(d, ball(x, y, z), 0.1) : d;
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
        d = smin(d, hoof(x, y, z), 0.06);
        return smin(smin(rest, top, S.meltBlend), d, 0.04);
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
    const stump = roundCone(hip, foot, S.legR, S.footR);
    const [fx, fy, fz] = foot;
    return {
      foot,
      dir,
      bound: bound([hip, foot], [S.legR, S.footR]),
      distance(x: number, y: number, z: number) {
        if (S.stands) return smax(stump(x, y, z), -y, 0.08);
        const along = (x - fx) * dir[0] + (y - fy) * dir[1] + (z - fz) * dir[2];
        return smax(stump(x, y, z), along - 0.13, 0.1);
      },
    };
  }

  /**
   * An ear on `side`, in head space: a puffy felt ear folded over like the toy's. A short base
   * plate rises from the head's top corner to a fold, and a thick flap turns over that fold and
   * juts forward and out, narrowing to a rounded point, with the base showing behind it. Both lie
   * along the same fold line, so the top edge is one crisp rounded fold rather than a soft bend.
   */
  function ear(side: number) {
    const { earX, earUp, earScale } = S;
    const place = (o: Vec3) =>
      mirror(side, [earX + o[0] * earScale, earUp + o[1] * earScale, o[2] * earScale]);
    const base = place([0, 0, 0]);
    const fold = place([S.earFoldX, S.earFoldY, S.earFoldZ]);
    const tip = place([S.earTipX, S.earTipY, S.earTipZ]);
    // Short petals along each straight leg, so no joint shows as a ridge.
    const up = 6;
    const steps = 16;
    const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    const points = Array.from({ length: steps + 1 }, (_, i) =>
      i <= up ? lerp(base, fold, i / up) : lerp(fold, tip, (i - up) / (steps - up)),
    );
    const radius = (t: number) => {
      const flap = Math.max((t * steps - up) / (steps - up), 0);
      return (S.earR + (S.earTipR - S.earR) * flap * flap) * earScale;
    };
    const facing = mirror(side, [0.3, 0.3, 1]);
    const width = unit(cross(sub(points[1]!, points[0]!), facing));
    const segments = points.slice(1).map((p, i) => {
      const start = points[i]!;
      const r0 = radius(i / steps);
      const r1 = radius((i + 1) / steps);
      return petal(start, p, r0, r1, cross(width, sub(p, start)), S.earThick);
    });
    // A petal lies inside the sphere around its middle, and squashing only shrinks its distance by
    // `earThick`, so a petal that far away cannot change the blend and is skipped.
    const bounds = points.slice(1).map((p, i) => {
      const start = points[i]!;
      const middle = scaled([p[0] + start[0], p[1] + start[1], p[2] + start[2]], 0.5);
      const half = Math.hypot(...sub(p, start)) / 2;
      return { middle, reach: half + Math.max(radius(i / steps), radius((i + 1) / steps)) };
    });
    const whole = bound(
      points,
      points.map((_, i) => radius(i / steps)),
    );
    return {
      bound: { center: fromHead(whole.center), reach: whole.reach * hs },
      distance: inHead((x, y, z) => {
        let d = Infinity;
        for (let i = 0; i < steps; i += 1) {
          const { middle, reach } = bounds[i]!;
          const [dx, dy, dz] = [x - middle[0], y - middle[1], z - middle[2]];
          const far = Math.sqrt(dx * dx + dy * dy + dz * dz) - reach;
          if (far * S.earThick >= d + 0.06) continue;
          d = smin(d, segments[i]!(x, y, z), 0.06);
        }
        return d;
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

  /** The snout, in head space: a short rounded oval cylinder, wider than tall, on the face. */
  const snout = inHead((x, y, z) => {
    const round = 0.11;
    const sx = x / 1.35;
    const sy = y - SNOUT_UP;
    const q = Math.sqrt(sx * sx + sy * sy) - 0.24 + round;
    const w = Math.abs(z - (FACE_Z + 0.03)) - 0.16 + round;
    return Math.min(Math.max(q, w), 0) + Math.hypot(Math.max(q, 0), Math.max(w, 0)) - round;
  });
  const nostril = inHead((x, y, z) =>
    ellipsoid(Math.abs(x) - 0.115, y - SNOUT_UP - 0.01, z - FACE_Z - 0.2, 0.046, 0.074, 0.1),
  );
  const snoutBound = { center: fromHead([0, SNOUT_UP, FACE_Z]), reach: 0.45 * hs };
  const head = inHead(skull);

  const arms = [arm(-1), arm(1)];
  const legs = [leg(-1), leg(1)];
  const ears = [ear(-1), ear(1)];

  /** Each part's own distance at a point, by part index. */
  function partDistances(x: number, y: number, z: number, out: Float64Array) {
    out[BODY] = torso(x, y, z);
    out[HEAD] = head(x, y, z);
    out[EAR_L] = ears[0]!.distance(x, y, z);
    out[EAR_R] = ears[1]!.distance(x, y, z);
    out[SNOUT] = smax(snout(x, y, z), -nostril(x, y, z), 0.03);
    out[ARM_L] = arms[0]!.distance(x, y, z);
    out[ARM_R] = arms[1]!.distance(x, y, z);
    out[LEG_L] = legs[0]!.distance(x, y, z);
    out[LEG_R] = legs[1]!.distance(x, y, z);
  }

  /** How far a point is outside a part's bounding sphere, so far points skip its exact distance. */
  const outside = (x: number, y: number, z: number, b: { center: Vec3; reach: number }) =>
    Math.sqrt((x - b.center[0]) ** 2 + (y - b.center[1]) ** 2 + (z - b.center[2]) ** 2) - b.reach;

  /**
   * The whole pig: every part melted together, with the creases a clay toy has between them. A
   * waving pig's arms are pieces of their own (`waves`), meshed apart and left out `withArms` false.
   */
  function pigDistance(x: number, y: number, z: number, withArms = true) {
    let d = smin(torso(x, y, z), head(x, y, z), 0.07);
    for (let side = 0; side < 2; side += 1) {
      if (S.waves) d = smin(d, arms[side]!.ball(x, y, z) + S.armR * S.cup, S.shoulderBlend);
      if (withArms && outside(x, y, z, arms[side]!.bound) < d + 0.12)
        d = S.waves ? Math.min(d, arms[side]!.distance(x, y, z)) : arms[side]!.joined(d, x, y, z);
      if (outside(x, y, z, legs[side]!.bound) < d + 0.14)
        d = smin(d, legs[side]!.distance(x, y, z), 0.06);
      if (outside(x, y, z, ears[side]!.bound) < d + 0.12)
        d = smin(d, ears[side]!.distance(x, y, z), 0.06);
    }
    if (outside(x, y, z, snoutBound) < d + 0.06) {
      d = smin(d, snout(x, y, z), 0.06);
      d = smax(d, -nostril(x, y, z), 0.03);
    }
    return d;
  }

  const face = {
    eye: { x: 0.5 * hs, y: S.headY + 0.03 * hs },
    smile: { y: S.headY - 0.48 * hs, halfWidth: 0.13 * hs },
    blush: { x: 0.72 * hs, y: S.headY - 0.31 * hs, radius: 0.33 * hs },
    scale: hs,
  };

  let cached: PigMesh | null = null;

  /**
   * Meshes the pig and skins it: each vertex follows the bones of the parts it is closest to,
   * blended across the creases so a bend stays soft.
   */
  function mesh(): PigMesh {
    if (cached) return cached;
    const cell = 0.024;
    const body = (x: number, y: number, z: number) => pigDistance(x, y, z, !S.waves);
    const { mesh, piece } = joinMeshes([
      meshSdf(body, [-1.6, -0.1, -1.1], [1.6, S.top, 1.45], cell),
      ...(S.waves
        ? arms.map(({ bound }, side) =>
            meshSdfAround((x, y, z) => arms[side]!.distance(x, y, z), bound, cell),
          )
        : []),
    ]);
    const count = mesh.positions.length / 3;
    // Soften the shading a little everywhere but the snout, whose exact normals keep the nostrils
    // crisp. More passes than this blur the creases and the body loses its form.
    const neighbors = meshNeighbors(mesh.indices, count);
    const exactNormals = mesh.normals.slice();
    relaxMesh(mesh, neighbors, 3, 2);
    const skin = pigSkin(count, arms, S.elbowBlend);
    const regions = new Float32Array(count * 3);
    const field = new Float32Array(count);
    const hoofs = new Float32Array(count * 3);
    const creases = new Float32Array(count * 3);
    const d = new Float64Array(PARTS);
    const order = Array.from({ length: PARTS }, (_, i) => i);
    for (let v = 0; v < count; v += 1) {
      const x = mesh.positions[v * 3]!;
      const y = mesh.positions[v * 3 + 1]!;
      const z = mesh.positions[v * 3 + 2]!;
      partDistances(x, y, z, d);
      // On a waving pig, the arm a vertex lies on (0 or 1), or -1 on the body.
      const own = piece[v]! - 1;
      // The body meets each arm at the ball round its pivot, which turns in place as the arm
      // rises, so the crease there holds in any pose.
      if (S.waves && own < 0)
        for (let side = 0; side < 2; side += 1) d[ARM_L + side] = arms[side]!.ball(x, y, z);
      order.sort((a, b) => d[a]! - d[b]!);

      // The crease between the two nearest parts (an arm or a leg and the body, an ear and the
      // head, the head and the body). The pair is ordered by part, so the difference keeps its
      // sign across the seam and changes about linearly through 0 on it. In a blend of width k
      // both distances are k / 4 on the seam, so the narrow creases (0.04 to 0.07) are told from
      // the wide shoulder blend (0.12). The snout stands proud of the face with no crease, so it
      // gets none.
      const a = Math.min(order[0]!, order[1]!);
      const b = Math.max(order[0]!, order[1]!);
      creases[v * 3] = own < 0 ? d[a]! - d[b]! : 0;
      creases[v * 3 + 1] = b === SNOUT || own >= 0 ? 0 : smooth(0.028, 0.02, (d[a]! + d[b]!) / 2);

      // Skin (`pigSkin`), from the parts sorted nearest first. A waving pig's arm and body each
      // follow only their own bones, every other part put far away.
      if (S.waves)
        for (let part = 0; part < PARTS; part += 1) {
          const isArm = part === ARM_L || part === ARM_R;
          if (own < 0 ? isArm : part !== ARM_L + own) d[part] = FAR;
        }
      order.sort((a, b) => d[a]! - d[b]!);
      const nearest = d[order[0]!]!;
      skin.weigh(v, x, y, z, d, order, nearest);

      // Colors: the snout where it stands proud of the face, the hoof caps at the arm tips and the
      // feet, the inside of the nostrils, and a soft blush on each cheek.
      const snoutAmount =
        own >= 0 ? 0 : smooth(-0.015, 0.015, Math.min(d[HEAD]!, d[BODY]!) - d[SNOUT]!);
      if (snoutAmount > 0) {
        const n = [0, 1, 2].map(
          (c) =>
            mesh.normals[v * 3 + c]! +
            (exactNormals[v * 3 + c]! - mesh.normals[v * 3 + c]!) * snoutAmount,
        );
        const length = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
        for (let c = 0; c < 3; c += 1) mesh.normals[v * 3 + c] = n[c]! / length;
      }
      // Each ramps up over a few vertices across its edge, so the field is smooth enough to cut
      // cleanly at 0.5, and fades out where its limb meets the body.
      const normal: Vec3 = [
        mesh.normals[v * 3]!,
        mesh.normals[v * 3 + 1]!,
        mesh.normals[v * 3 + 2]!,
      ];
      let hoof = 0;
      let split = 0;
      let pawTip = 0;
      // Measured from the hoof on this side everywhere (from the foot below a standing pig's
      // hips, far from either split), so it changes smoothly between vertices.
      const sideArm = arms[x < 0 ? 0 : 1]!;
      const across =
        S.stands && y < S.hipY
          ? x - legs[x < 0 ? 0 : 1]!.foot[0]
          : dot(sub([x, y, z], sideArm.wrist), sideArm.across);
      for (let side = 0; side < 2; side += 1) {
        const limb = arms[side]!;
        const onArm = smooth(0.04, 0, d[ARM_L + side]! - nearest);
        // Measured along the forearm, so the whole round end of the hand is hoof, not just the
        // part that turns down.
        const past = dot(sub([x, y, z], limb.wrist), limb.forearm);
        // A jointed mitten paw has no hoof: its tip just warms softly to the snout's coral.
        const hoofed = S.waves ? 0 : onArm;
        pawTip = Math.max(
          pawTip,
          (onArm - hoofed) * smooth(S.hoofStart - 0.04, S.hoofStart + 0.14, past),
        );
        // The toes' split: a dark line down the middle of the hoof's front, as on the toy.
        split = Math.max(
          split,
          hoofed *
            smooth(S.hoofStart, S.hoofStart + 0.06, past) *
            smooth(0.1, 0.4, dot(normal, limb.front)),
        );
        hoof = Math.max(hoof, hoofed * smooth(S.hoofStart - 0.05, S.hoofStart + 0.05, past));
        // The leg's hoof, measured on the leg's own surface, not by which part is nearest, so a
        // hand resting close by cannot bite into its color.
        const foot = legs[side]!;
        const onLeg = smooth(0.04, 0.015, d[LEG_L + side]!);
        if (S.stands) {
          // A trotter: the bottom of the foot, split down its front like the hands.
          const low = smooth(S.trotter + 0.03, S.trotter - 0.03, y);
          hoof = Math.max(hoof, onLeg * low);
          split = Math.max(split, onLeg * low * smooth(0.1, 0.4, normal[2]));
        } else {
          // A sole: the flat end of the leg, facing along it, inside a pink rim.
          const end = smooth(0.07, 0.1, dot(sub([x, y, z], foot.foot), foot.dir));
          hoof = Math.max(hoof, onLeg * end * smooth(0.7, 0.9, dot(normal, foot.dir)));
        }
      }
      const inNostril = smooth(0.03, 0, Math.abs(nostril(x, y, z))) * snoutAmount;
      const { x: bx, y: by, radius } = face.blush;
      const cheek = Math.min(Math.hypot(Math.abs(x) - bx, y - by) / radius, 1);
      const blush = z > 0.2 * hs && own < 0 ? (1 - cheek * cheek) ** 2 * (1 - snoutAmount) : 0;
      regions.set([Math.max(snoutAmount, pawTip * 0.3), inNostril, blush], v * 3);
      field[v] = hoof;
      hoofs[v * 3 + 1] = across;
      hoofs[v * 3 + 2] = split;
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
    cached = { ...mesh, skinIndex: skin.index, skinWeight: skin.weight, regions, hoofs, creases };
    return cached;
  }

  function onSurface(x: number, y: number): { point: Vec3; normal: Vec3 } {
    let z = 2;
    for (let i = 0; i < 200; i += 1) {
      const d = pigDistance(x, y, z);
      if (d < 0.0005) break;
      z -= Math.max(d, 0.001);
    }
    const h = 0.002;
    const normal = unit([
      pigDistance(x + h, y, z) - pigDistance(x - h, y, z),
      pigDistance(x, y + h, z) - pigDistance(x, y - h, z),
      pigDistance(x, y, z + h) - pigDistance(x, y, z - h),
    ]);
    return { point: [x, y, z], normal };
  }

  return {
    bones: [
      { name: "root", parent: -1, at: [0, 0, 0] },
      { name: "body", parent: 0, at: [0, 0, 0] },
      { name: "head", parent: 0, at: fromHead([0, -0.65, 0]) },
      { name: "earL", parent: 2, at: fromHead([-S.earX, S.earUp, 0]) },
      { name: "earR", parent: 2, at: fromHead([S.earX, S.earUp, 0]) },
      { name: "snout", parent: 2, at: fromHead([0, SNOUT_UP, 0.95]) },
      { name: "armL", parent: 0, at: [-S.shoulderX, S.shoulderY, S.shoulderZ] },
      { name: "armR", parent: 0, at: [S.shoulderX, S.shoulderY, S.shoulderZ] },
      { name: "legL", parent: 0, at: [-S.hipX, S.hipY, S.hipZ] },
      { name: "legR", parent: 0, at: [S.hipX, S.hipY, S.hipZ] },
      { name: "foreL", parent: 6, at: arms[0]!.elbow },
      { name: "foreR", parent: 7, at: arms[1]!.elbow },
    ],
    face,
    waves: S.waves,
    hands: arms.map(({ wrist, front }) => ({ wrist, front })),
    outfit: S.outfit,
    torso,
    skull: inHead(skull),
    view: S.view,
    shadow: S.shadow,
    mesh,
    onSurface,
  };
}
