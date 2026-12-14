import type { PetHatchedStage } from "@zoption/shared";

import type { Vec3 } from "./sdfMesh";

// The young pig's stages: each one's proportions, which pigShape.ts builds the figure from. A grown
// pig is modeled outright (pigGrown.ts).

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
  // How much the breath scales the body across, up, and forward (about the floor).
  breath: [0.012, 0.02, 0.012] as Vec3,
  // A waving arm's raised pose (see `waveArm` in pigScene.ts): its lean out from upright
  // (radians), and how far it tips forward so its hoof can clear the face.
  waveLean: 1.1,
  waveAhead: 0.05,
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

export const SHAPES: Record<Extract<PetHatchedStage, "baby" | "juvenile">, PigShape> = {
  baby: BABY,
  juvenile: JUVENILE,
};
