import type { PetHatchedStage } from "@zoption/shared";

import { pigArm } from "./pigArm";
import {
  ARM_L,
  ARM_R,
  BODY,
  EAR_L,
  EAR_R,
  HEAD,
  LEG_L,
  LEG_R,
  PARTS,
  pigSkin,
  SNOUT,
} from "./pigSkin";
import {
  blurAttribute,
  bound,
  cross,
  dot,
  ellipsoid,
  joinMeshes,
  meshNeighbors,
  meshSdf,
  meshSdfAround,
  mirror,
  relaxMesh,
  roundCone,
  scaled,
  smax,
  smin,
  smooth,
  sub,
  unit,
  type SdfMesh,
  type Vec3,
} from "./sdfMesh";

// The pig's shape as one signed distance field, modeled on a soft clay toy figure: a big round
// head with full cheeks on a chubby round body, ears that rise from the top corners and flop
// forward, little arms resting on the belly ending in split hooves, stubby legs, and a short snout
// with deep nostrils. The Baby sits with its legs stretched forward showing round soles; the
// Juvenile is the same toy a little older, standing on its legs, and the Adult older again, taller
// on longer legs. Every part melts into its neighbor (`smin`), so the figure is one seamless piece
// with soft creases, like the toy; the Baby's arms (pigArm.ts) melt in only at the shoulder, and a
// standing pig's are jointed pieces of their own.
//
// Units: the floor is y = 0, the figure faces +z, and the Baby stands about 3 units tall.

export type Field = (x: number, y: number, z: number) => number;

/** The stages that draw as the 3D pig. */
export type PigStage = PetHatchedStage;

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
  // How wide a blend melts each leg into the body.
  legBlend: 0.06,
  // A standing pig's arm that hugs the body's side (see `pigArm`): how far off the body it lies, as
  // a share of its thickness (0: it follows its bowed curve and settles instead).
  hug: 0,
  // A haunch over each leg's top, melted into it: an ellipsoid's middle height and depth (z) and
  // its half width, height, and depth, so from the side the rump flows into a round thigh rather
  // than tucking into the leg (all 0: the leg alone).
  haunch: [0, 0, 0, 0, 0] as readonly [number, number, number, number, number],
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
  // Whether a tap waves only the left arm (the viewer's left), the other resting at its side.
  oneHand: false,
  // How much the breath scales the body across, up, and forward (about the floor).
  breath: [0.012, 0.02, 0.012] as Vec3,
  // A waving arm's raised pose (see `wavePose` on the model): its lean out from upright and its
  // forearm's curl back in (radians). The Juvenile's short arm waves straight and wide.
  waveLean: 1.1,
  waveCurl: 0,
  // How far a raised arm tips forward (negative: back), so its hoof can clear the face.
  waveAhead: 0.05,
  // How much longer a raised arm's upper arm stretches (a share of its length), and how far its
  // wrist turns about the forearm (radians).
  waveReach: 0,
  waveTwist: 0,
  // How far a raised arm's forearm tips toward the viewer, as a share of its length.
  waveFlex: 0,
  // How much a raised arm's forearm swells, and how much its whole arm slims, as shares of its
  // size: slimmed, the thick root it swings out of the body is no wider than the forearm.
  waveGrow: 0,
  waveSlim: 0,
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
  // How far a trotter's split turns from facing forward to facing the body (0 to 1), so from
  // behind its two toes lie one behind the other instead of showing as two prongs.
  hoofIn: 0,
  // A standing pig's arm instead ends in a round mitten: the arm narrows from `armR` to `handR` at
  // the wrist and swells again to `pawR` over its last `pawLen` (0: no mitten, the Baby's taper).
  pawR: 0,
  pawLen: 0.3,
  // How far out (sideways) a mitten arm bows at its middle, off the straight shoulder-to-paw line.
  armBow: 0.04,
  // A mitten paw's trotter: two blunt toes side by side down its end, each `toeR` of the paw's
  // radius at its root, parted `cleft` half wide from `cleftFrom` past the wrist (0: a smooth paw).
  toeR: 0,
  cleft: 0,
  cleftFrom: 0,
  // A waving arm is its own piece ending in a ball round its pivot, `ballR` times the arm's radius,
  // set in a cup the torso swells into: a sphere `cup` radii smaller on that center, `shoulderBlend`.
  ballR: 1,
  // How wide that ball melts into the arm, so a ball fuller than the arm tapers into it.
  ballBlend: 0.1,
  cup: 0.15,
  shoulderBlend: 0.24,
  // The torso's slope from the neck out to that cup: a cone from (`x`, `up` above the shoulder,
  // `z`) inside the neck, `r` thick there, to the cup, so the outline runs from under the cheek
  // over the shoulder in one curve (`r` 0: the cup alone).
  yoke: [0, 0, 0, 0] as readonly [number, number, number, number],
  // How thick that slope ends at the shoulder, as a share of the arm's ball.
  yokeEnd: 1.03,
  // How wide the chin melts into the body: 0.07 is a narrow crease, more a soft fold.
  chinBlend: 0.07,
  // How wide the head melts into the body round the back of the neck (0: the chin's all round).
  neckBack: 0,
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
  // The top of the box the shape is meshed in, just above the ears, and its half width, depth
  // behind, and depth in front.
  top: 3.15,
  box: [1.6, 1.1, 1.45] as Vec3,
  // How far back the camera stands, as a share of the Baby's view, so the figure fits the canvas,
  // and the soft floor shadow's width, depth, and how far forward it sits.
  view: 1,
  shadow: [3.4, 1.9, 0.25] as Vec3,
  // Whether it wears the Legend's outfit (pigOutfit.ts).
  outfit: false,
};

export type PigShape = typeof BABY;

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
  tummyZ: 0.42,
  tummyRy: 0.6,
  // Each shoulder's ball sits about half sunk into the body's side.
  shoulderX: 0.88,
  shoulderY: 1.48,
  shoulderZ: 0.28,
  elbowX: 0.92,
  elbowY: 1.3,
  elbowZ: 0.4,
  wristX: 1.04,
  wristY: 1.1,
  wristZ: 0.44,
  armR: 0.25,
  handR: 0.165,
  pawR: 0.18,
  handDroop: 0,
  // Short straight arms hang clear of the body to a round trotter: its end hoof-colored past
  // `hoofStart`, like the feet, and split into two toes down its front.
  hoofLen: 0,
  hoofStart: 0.05,
  toeR: 0.55,
  cleft: 0.022,
  cleftFrom: 0.04,
  armRest: 0.95,
  restOut: 0.9,
  restFrom: 0,
  restOver: 0.9,
  waves: true,
  // A full round shoulder: the ball a little fatter than the arm and tapering into it, in a cup
  // just inside it (so the body's slope meets the ball almost level, with no notch), the slope from
  // the neck filling the hollow under the cheek, and the nape melted in, so neck and shoulder read
  // as one curve. The ball stays a sphere on the pivot, so all of it holds through the wave.
  ballR: 1.1,
  ballBlend: 0.28,
  cup: 0.08,
  shoulderBlend: 0.4,
  yoke: [0.4, 0.28, 0.2, 0.12],
  neckBack: 0.1,
  elbowBlend: [-0.25, 0.25],
  stands: true,
  hipX: 0.42,
  hipY: 0.55,
  hipZ: 0.06,
  footX: 0.47,
  footY: 0.28,
  footZ: 0.2,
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
  // A small head on a big body, like the reference: the head is about a third of its height.
  headY: 2.95,
  headScale: 0.72,
  // A pear: the head sits low on a torso that narrows (`bodyTaper`) under it and swells low and
  // wide at the belly, which ends above the legs, so the body alone makes the outline. From the
  // side the back slopes gently and the round tummy hangs low and forward, so the body is one
  // convex pear rather than a top bulging both ways.
  bodyY: 1.72,
  bodyRx: 1.15,
  bodyRy: 1.12,
  bodyRz: 0.95,
  bodyTaper: 0.56,
  tummyY: 1.03,
  tummyZ: 0.62,
  tummyRx: 1.36,
  tummyRy: 0.52,
  tummyRz: 0.67,
  shoulderX: 0.98,
  shoulderZ: 0.2,
  yoke: [0.5, 0.5, 0.22, 0.3],
  shoulderY: 1.85,
  elbowX: 1.25,
  elbowY: 1.25,
  elbowZ: 0.47,
  // Short, thick arms from the shoulders just below the jaw hug the body's sides (`hug`): from
  // the side each hangs nearly straight down behind the belly's front, its hoof pointing down
  // on the side of the belly; from the front they slope off low, sloping shoulders and rest on
  // the belly's sides. Each is a round tube of even thickness, hanging straight down at about the
  // middle of the body's depth, ending in a short dark hoof cap (`hoofStart`).
  wristX: 0.95,
  wristY: 1.05,
  wristZ: 0.22,
  armR: 0.26,
  handR: 0.25,
  pawR: 0.2,
  hoofStart: 0.12,
  hipX: 0.55,
  hipY: 0.87,
  hipZ: 0.09,
  footX: 0.56,
  footY: 0.34,
  footZ: 0.27,
  legR: 0.46,
  footR: 0.41,
  trotter: 0.18,
  ballBlend: 0.3,
  shoulderBlend: 0.3,
  top: 3.8,
  box: [1.75, 1.3, 1.55],
  view: 1.11,
  shadow: [3.1, 1.7, 0.17],
  // One arm waves, its upper arm out and up and its forearm curled up from the elbow to about
  // ear height beside the head; two raised arms read as hands up.
  oneHand: true,
  // A tall body breathes forward: scaled up or out about the floor, it would pull its shoulders
  // away from the head and widen its hips with every breath.
  breath: [0.005, 0.005, 0.025],
  waveLean: 0.75,
  waveCurl: 0.6,
  yokeEnd: 0.92,
  // The hooves sit on the belly, mostly forward of it, so from the side they stay behind its front.
  armRest: 0.35,
  restOut: 0.2,
  // The chin melts into the chest in a soft fold, not a crease under the jaw.
  chinBlend: 0.25,
  // The back of the head runs into the back in one curve, with no step at the nape.
  neckBack: 0.5,
  armBow: 0.2,
  tummyBlend: 0.55,
  restFrom: 0.15,
  restOver: 0.4,
  ballR: 1.0,
  waveAhead: -0.5,
  // A rounder skull, so the crown arches instead of reading as a flat-topped block.
  headP: 2.0,
  // The belly's underside rounds into the thighs in one curve, not a shelf over the legs, and
  // from the side the rump fills into the thigh with a soft fillet, not a notch.
  legBlend: 0.34,
  // Deep haunches, narrow across, so from the side the rump and belly flow into round thighs with
  // no notch over the legs, while from the front the legs stay as wide as before.
  haunch: [0.72, 0.18, 0.36, 0.48, 0.75],
  // The waving arm rises up and out to the side, as thick as at rest, its forearm bent gently on
  // up so the hoof stands well out beside the head at about ear height, the wrist turned so the
  // hoof faces the viewer. It tips a little back (`waveAhead`), since the arm hangs forward of
  // the body's middle, so from the side the hoof shows by the ear, not over the cheek. The short
  // arm stretches a lot to reach that high.
  waveReach: 1.6,
  waveTwist: 1.6,
  waveFlex: 0.2,
  waveGrow: 0,
  waveSlim: 0.1,
  hug: 0.15,
  // The hooves' split faces the body, so from behind no two prongs show.
  hoofIn: 1,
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
  /** Whether a tap waves only the left arm, the right one resting at its side. */
  oneHand: boolean;
  /** How much the breath scales the body across, up, and forward (about the floor). */
  breath: Vec3;
  /**
   * Whether a waving arm rises straight from the shoulder, its elbow kept at its rest bend (a
   * mittened panda's soft limb), rather than folding its forearm over the other way.
   */
  straightWave?: boolean;
  /**
   * A standing pig's raised arm: how far it leans out from upright, and how far its forearm then
   * curls back in toward upright (radians), so it waves in a soft curve rather than a rod, how
   * far it tips forward, how much longer its upper arm stretches while raised (a share of its
   * length), how far its wrist turns about the forearm (radians), and how far its forearm then
   * tips toward the viewer (a share of its length), so the hoof's sole faces the camera, and how
   * much its forearm swells and its whole arm slims while raised (shares of their size).
   */
  wavePose?: {
    lean: number;
    curl: number;
    ahead: number;
    reach: number;
    twist: number;
    flex: number;
    grow: number;
    slim: number;
  };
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
   * A leg on `side`: a short thick stump from the hip, either stretched forward to a flat round
   * sole (sitting) or standing flat on the floor (standing).
   */
  function leg(side: number) {
    const hip = mirror(side, [S.hipX, S.hipY, S.hipZ]);
    const foot = mirror(side, [S.footX, S.footY, S.footZ]);
    const dir = unit(sub(foot, hip));
    const cone = roundCone(hip, foot, S.legR, S.footR);
    const [hy, hz, hrx, hry, hrz] = S.haunch;
    const thigh: Vec3 = [hip[0], hy, hz];
    const stump: Field = hrx
      ? (x, y, z) =>
          smin(cone(x, y, z), ellipsoid(x - thigh[0], y - hy, z - hz, hrx, hry, hrz), S.legBlend)
      : cone;
    const [fx, fy, fz] = foot;
    return {
      foot,
      dir,
      bound: hrx
        ? bound([hip, foot, thigh], [S.legR, S.footR, Math.max(hrx, hry, hrz)])
        : bound([hip, foot], [S.legR, S.footR]),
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

  const arms = [pigArm(S, torso, -1), pigArm(S, torso, 1)];
  // Each cup and the torso's slope up from it to the neck. The cup is a sphere on the arm's pivot
  // smaller than its ball, so the ball covers it in any pose.
  const cups = arms.map(({ shoulder }, side): Field => {
    const cupR = S.armR * (S.ballR - S.cup);
    const [yx, up, yz, yr] = S.yoke;
    if (!yr)
      return (x, y, z) => Math.hypot(x - shoulder[0], y - shoulder[1], z - shoulder[2]) - cupR;
    // The slope ends `yokeEnd` of the ball: just over it, so the outline runs from the neck down
    // over the shoulder into the arm with no notch where the ball would stand proud of the body;
    // or, on a grown pig, inside it, so the shoulder a raised arm leaves behind still slopes.
    const overBall = S.armR * S.ballR * S.yokeEnd;
    return roundCone([(side ? 1 : -1) * yx, S.shoulderY + up, yz], shoulder, yr, overBall);
  });
  /** The torso with its shoulders, which the sash is laid on. */
  const shoulders: Field = (x, y, z) => {
    let d = torso(x, y, z);
    if (S.waves) for (const cup of cups) d = smin(d, cup(x, y, z), S.shoulderBlend);
    return d;
  };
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
    // The chin sits on the body in a crease `chinBlend` wide; round the sides and back of a standing
    // pig's neck it melts in over `neckBack`, so the nape and the slope down to the shoulders are one
    // curve.
    const neck = S.neckBack
      ? S.chinBlend + (S.neckBack - S.chinBlend) * smooth(0.35, -0.2, z)
      : S.chinBlend;
    let d = smin(torso(x, y, z), head(x, y, z), neck);
    for (let side = 0; side < 2; side += 1) {
      if (S.waves) d = smin(d, cups[side]!(x, y, z), S.shoulderBlend);
      if (withArms && outside(x, y, z, arms[side]!.bound) < d + 0.12)
        d = S.waves ? Math.min(d, arms[side]!.distance(x, y, z)) : arms[side]!.joined(d, x, y, z);
      if (outside(x, y, z, legs[side]!.bound) < d + 0.08 + S.legBlend)
        d = smin(d, legs[side]!.distance(x, y, z), S.legBlend);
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
      meshSdf(body, [-S.box[0], -0.1, -S.box[1]], [S.box[0], S.top, S.box[2]], cell),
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
        const hoofed = onArm;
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
      regions.set([snoutAmount, inNostril, blush], v * 3);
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
    oneHand: S.oneHand,
    breath: S.breath,
    wavePose: {
      lean: S.waveLean,
      curl: S.waveCurl,
      ahead: S.waveAhead,
      reach: S.waveReach,
      twist: S.waveTwist,
      flex: S.waveFlex,
      grow: S.waveGrow,
      slim: S.waveSlim,
    },
    hands: arms.map(({ wrist, front }) => ({ wrist, front })),
    outfit: S.outfit,
    torso: shoulders,
    skull: inHead(skull),
    view: S.view,
    shadow: S.shadow,
    mesh,
    onSurface,
  };
}
