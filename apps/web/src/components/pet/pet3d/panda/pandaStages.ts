import type { PetHatchedStage } from "@zoption/shared";

import type { LiveWavePose } from "../liveWave";

// The panda's stages: each one's proportions, which pandaShape.ts builds the figure from.

type Vec3 = readonly [number, number, number];

/**
 * The Baby's proportions, fitted to the reference toy's photo (its outline and where its features
 * sit). Lengths are in figure units; `p` is a superellipse exponent (2 is a plain ellipse).
 */
const BABY = {
  headY: 2.01,
  headRx: 1.14,
  headRy: 0.96,
  headRz: 0.92,
  headTaper: 0.16,
  headP: 2.05,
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
  /** How far the shoulder band's lower edge drops at the sides, toward the arms. */
  saddleDrop: 0.5,
  /** A mittened panda's chest yoke: its lower edge's height under the chin, and its drop at the sides. */
  yokeTop: 0,
  yokeDrop: 0,
  // How many of the arm's 12 segments, from the shoulder, melt into the body over the wide blend.
  melt: 3,
  // A waving arm's pose (see `straightPose` in pigShape.ts): how high it rises above level and
  // how far its forearm curls on up (radians). The Juvenile's short arm waves straight.
  waveLift: 0.55,
  waveCurl: 0,
  // How much longer a waving arm's upper arm stretches while raised, as a share of its length.
  waveReach: 0,
  // How far a waving arm's wrist turns about the forearm as it rises (radians).
  waveTwist: 0,
  // How far a waving arm tips forward as it rises (negative: back), as a share of its rise.
  waveAhead: 0.4,
  // A lively wave (null: the arm swings up whole to its raised pose and wags there): the path its
  // upper arm and forearm follow (see liveWave.ts), and how far the body leans toward the waving
  // arm (radians). A lively wave also grins, holds a happy squint, and keeps its feet planted.
  waveLive: null as LiveWavePose | null,
  waveBodyLean: 0,
  // Whether a tap waves the arms. Only arms that hang clear of the body below the shoulder can lift
  // away: an arm lying on the belly would drag the belly's skin up with it.
  waves: false,
  // Whether a tap waves only the left arm (the viewer's left), the other resting at its side.
  oneHand: false,
  // How much the breath scales the body across, up, and forward (about the floor).
  breath: [0.012, 0.02, 0.012] as Vec3,
  // How far the head rises and falls with the breath.
  headBob: 0.012,
  // Where the skin blends from the upper arm to the forearm: from and to, as a share of the arm's
  // length past the elbow (negative is before it). A waving arm's elbow turns through twice its
  // rest bend, and a thick arm bent that far needs a wide blend, or the inside of its elbow crumples.
  elbowBlend: [-0.12, 0.12] as readonly [number, number],
  // The hoof: a cone `hoofR` thick reaching `hoofLen` from the wrist and narrowing to `hoofPoint`
  // of that, turned down by `hoofDown` and back toward the belly by `hoofBack` from the forearm's
  // line, so it continues the hand to a point.
  hoofR: 0.14,
  // A standing panda's arm (`mitten` above 0) ends in a paw instead of a hoof: the arm slims evenly
  // from the shoulder to `wristR` of its shoulder's thickness, then opens into a padded paw with
  // four fingers (pandaHand.ts), melted on with no step.
  mitten: 0,
  wristR: 0.8,
  // How far the paw's palm turns in toward the body from facing forward (radians).
  palmIn: Math.PI / 4,
  hoofLen: 0.1,
  hoofDown: 0.05,
  hoofPoint: 0.9,
  hoofBack: 0.1,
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
  // Each ear (in head space) is a round, flattened bun centered at (`earX`, `earUp`), half sunk
  // into the head's top corner, `earR` wide and tall and `earThick` thick, turned out by `earTurn`
  // and back by `earTilt` (radians), with a soft hollow cupped into its front.
  earX: 0.74,
  earUp: 0.64,
  earR: 0.3,
  earThick: 0.16,
  earTurn: 0.55,
  earTilt: 0.25,
  // The top of the box the shape is meshed in, just above the ears, and its half width, depth
  // behind, and depth in front.
  top: 3.15,
  box: [1.6, 1.1, 1.45] as Vec3,
  // How far back the camera stands, as a share of the Baby's view, so the figure fits the canvas,
  // and the soft floor shadow's width, depth, and how far forward it sits.
  view: 1,
  shadow: [3.4, 1.9, 0.25] as Vec3,
  // Whether it wears the Legend's outfit (pandaOutfit.ts).
  outfit: false,
  // How much higher the camera stands and aims (figure units), so a big figure keeps its headroom
  // for the hop with less floor below it.
  frameUp: 0,
  // Whether it is the grown panda, modeled by pandaGrown.ts rather than from the proportions above,
  // with two little front teeth and ivory claws on its paws and feet (pandaDetails.ts).
  grown: false,
};

export type PandaShape = typeof BABY;

/**
 * The Juvenile: the Baby a little older, standing on two chubby legs, with the Juvenile pig's
 * proportions (`pigShape.ts`) so the two species grow alike. Its short arms hang clear of the body,
 * ending in round paws, so a tap can wave them.
 */
const JUVENILE: PandaShape = {
  ...BABY,
  headY: 2.5,
  headScale: 0.92,
  bodyY: 1.22,
  bodyRx: 0.95,
  bodyRy: 1.05,
  bodyRz: 0.88,
  bodyTaper: 0.2,
  tummyY: 1.02,
  tummyZ: 0.42,
  tummyRy: 0.6,
  shoulderX: 0.76,
  shoulderY: 1.56,
  shoulderZ: 0.36,
  elbowX: 0.92,
  elbowY: 1.3,
  elbowZ: 0.38,
  wristX: 1.06,
  wristY: 1.04,
  wristZ: 0.52,
  armR: 0.225,
  handR: 0.17,
  handDroop: 0,
  hoofR: 0.17,
  mitten: 0.8,
  wristR: 0.7,
  hoofLen: 0.08,
  hoofPoint: 0.92,
  hoofDown: 0,
  hoofBack: 0,
  armRest: 1.6,
  restOut: 0.9,
  restFrom: 0,
  restOver: 0.15,
  saddleDrop: 0.25,
  yokeTop: 0.2,
  yokeDrop: 0.65,
  melt: 1,
  waves: true,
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
  top: 3.5,
  view: 1.04,
  shadow: [2.6, 1.4, 0.15],
};

/**
 * The Adult: a big, heavy standing panda, whose body is modeled in pandaGrown.ts (the toy
 * proportions it inherits go unused). What is left here is how it is framed and how it waves.
 */
const ADULT: PandaShape = {
  ...JUVENILE,
  grown: true,
  // A thick arm bent far at the elbow needs a wide blend, or it pinches to a waist there.
  elbowBlend: [-0.38, 0.38],
  top: 4.2,
  box: [1.85, 1.35, 1.6],
  view: 1.14,
  frameUp: 0.2,
  shadow: [3.45, 1.9, 0.2],
  // Its left arm waves up and well out from the sloping shoulder, clear of the head and ear, its
  // forearm bent up at the elbow so its paw rises beside its brow, palm to the viewer, while the
  // other rests at its side.
  oneHand: true,
  // A lively wave: the shoulder barely rises and the upper arm stands about 65 degrees out
  // from upright, tipped a little back, so the armpit stays under the chin and the paw waves
  // about level with the ears' tops, palm to the viewer, its edge outside the ear from the front
  // and at 35 degrees and clear of the frame's top. From the side it waves back over the ear,
  // never over the face. The forearm does the waving from the elbow: it stands about upright at
  // the head's side and opens about 40 degrees outward, while the upper arm barely sways. The body
  // leans about 1 degree toward it, so the head does not tip its ear into the paw.
  waveLive: {
    rise: 24,
    ahead: -0.05,
    foreAhead: -0.1,
    bendIn: 56,
    bendOut: 18,
    reach: 0.1,
    lift: 0.15,
    sway: 1,
    elbowLed: true,
  },
  waveBodyLean: 0.02,
  // A tall body breathes forward: scaled up or out about the floor, it would pull its shoulders
  // away from the head and widen its hips with every breath.
  breath: [0.005, 0.005, 0.025],
  // A grown head bobs only a little with the breath.
  headBob: 0.004,
};

/** The Legend: the Adult in its outfit, framed taller and wider for the straw hat and the staff. */
const LEGEND: PandaShape = {
  ...ADULT,
  outfit: true,
  view: 1.16,
  frameUp: 0.3,
  // Its waving paw rises lower, the upper arm a little shorter and the shoulder not lifting, so
  // it waves beside the hat's brim, never over it, and from the side its top stays well under
  // the brim.
  waveLive: { ...ADULT.waveLive!, reach: -0.2, lift: 0 },
};

export const SHAPES: Record<PetHatchedStage, PandaShape> = {
  baby: BABY,
  juvenile: JUVENILE,
  adult: ADULT,
  legend: LEGEND,
};
