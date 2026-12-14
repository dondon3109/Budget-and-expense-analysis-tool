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
  // How much higher the yoke's lower edge runs round the back than across the chest.
  yokeRise: 0,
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
  // The paw's size, as the arm thickness it was drawn for (0: the arm's own `armR`).
  pawSize: 0,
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
  // A long muzzle (head space), when `snoutOut` is above 0: a second, narrower oval `snoutWide` by
  // `snoutTall`, `snoutLong` front to back, set `snoutOut` ahead of the Baby's muzzle and melted
  // into it, so it runs forward from the face to a blunt tip, like a real panda's. The nose,
  // `noseSize` of the Baby's, sits on the tip's top.
  snoutOut: 0,
  snoutLong: 0,
  snoutWide: 0,
  snoutTall: 0,
  noseSize: 1,
  // How much rounder than the arm each mittened shoulder's ball is, and the blend that melts the
  // head into the body (wide, for one clean line from the shoulder up into the head).
  shoulderBall: 1,
  // How wide a blend melts each mittened shoulder's ball into the body.
  shoulderMelt: 0.22,
  // How much of each mittened arm's ball the body keeps as its own shoulder (1: all of it).
  socket: 1,
  // How far up the neck's slope each mittened arm carries its shoulder (see `arm` in
  // pandaShape.ts; 0: the ball alone).
  // How much further the white reaches down the middle of the chest under the chin (see `collarGap`).
  collarDip: 0,
  deltoid: 0,
  neckBlend: 0.07,
  // How much narrower the neck's blend is behind, so the nape tucks in (0: the same all round).
  napePinch: 0,
  // A grown panda's shoulders fill up toward its neck in a soft hump across its back and chest,
  // `yoke` thick (0 for none), so its outline runs from the head out over the shoulders in one
  // curve instead of dipping between them.
  yoke: 0,
  // A grown panda's neck slope (see `trunk` in pandaShape.ts): a cone from (x, y) under the head,
  // `r` thick, to each shoulder (r 0: none). The black stops `collarGap` below the head (0: at it).
  neckSlope: [0, 0, 0] as readonly [number, number, number],
  // A grown panda's black shawl (see `mesh` in pandaShape.ts): its lower edge's height above the
  // shoulder at the chest, under the arms, and down the back (all 0: the band and yoke instead).
  shawl: [0, 0, 0] as readonly [number, number, number],
  collarGap: 0,
  // A grown panda's black nape (see `mesh` in pandaShape.ts): how far below the head's middle it
  // reaches up the back of the head, and how much lower it sits toward the sides (0: none).
  nape: [0, 0] as readonly [number, number],
  // How wide a blend melts each leg into the body.
  legBlend: 0.06,
  // A mittened arm that hugs the body's side (see `arm` in pandaShape.ts): how far off the body it
  // lies, as a share of its thickness (0: it settles along its curve instead).
  hug: 0,
  // A haunch over each leg's top, melted into it: an ellipsoid's middle height and depth (z) and
  // its half width, height, and depth, so from the side the leg rises into a round thigh rather
  // than a peg (all 0: the leg alone).
  haunch: [0, 0, 0, 0, 0] as readonly [number, number, number, number, number],
  // A grown panda's white belly seen from the front: an oval's middle height, half width, and
  // half height, black outside it below the shawl (all 0: the shawl alone bounds the white).
  bellyOval: [0, 0, 0] as readonly [number, number, number],
  // Whether it shows two little front teeth and ivory claws on its paws and feet (pandaDetails.ts).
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
 * The Adult: the Juvenile grown up into a big, heavy panda: taller and much broader through the
 * body, shoulders, arms, and legs, with a bigger head on a long real-panda muzzle, two little front
 * teeth, and claws. Its camera stands back less than it grows, so it fills more of the canvas.
 */
const ADULT: PandaShape = {
  ...JUVENILE,
  // A small head on a big body, like the reference: the head is about a third of its height and
  // narrows a little to the jaw, where the body pinches in under it before the shoulders start.
  headY: 3.25,
  headScale: 0.75,
  headTaper: 0,
  // A pear: the torso narrows to sloping shoulders under the head and swells out low at the belly,
  // which ends above the legs, and the arms hang straight down its sides with the paws by the
  // hips, so from the front its outline matches the reference's. From the side the torso is
  // shallow, its back one gentle arc from the nape, and each leg rises into a deep haunch melted
  // widely into it, so it reads as one round pear on chunky thighs rather than an egg on a peg.
  // The shoulders sit far enough out that each arm comes out of the shawl high on the side.
  bodyY: 1.8,
  bodyRx: 0.92,
  bodyRy: 1.0,
  bodyRz: 0.74,
  bodyTaper: 0.58,
  tummyBlend: 0.5,
  tummyY: 1.28,
  tummyZ: 0.62,
  tummyRx: 1.06,
  tummyRy: 0.62,
  tummyRz: 0.56,
  shoulderX: 0.62,
  shoulderY: 2.55,
  shoulderZ: 0.0,
  elbowX: 1.0,
  elbowY: 1.38,
  elbowZ: 0.0,
  wristX: 0.75,
  wristY: 1.3,
  wristZ: 0.15,
  armR: 0.29,
  wristR: 0.62,
  // A slim arm that slopes off the shoulder, tapers to the wrist, and hangs down the side to a
  // big clawed paw beside the hip, like the reference's. It hugs the body from where the white
  // head meets the shawl, so from the side it hangs nearly straight down the middle of the
  // flank, behind the belly, its paw against the haunch.
  hug: 0.48,
  pawSize: 0.33,
  handR: 0.22,
  hoofR: 0.22,
  // Two thick legs with a gap between them from just under the belly, melted softly into it.
  hipX: 0.5,
  hipY: 1.1,
  hipZ: 0.09,
  footX: 0.5,
  footY: 0.37,
  footZ: 0.29,
  legR: 0.42,
  footR: 0.41,
  legBlend: 0.26,
  haunch: [0.85, 0.12, 0.3, 0.52, 0.62],
  top: 4.2,
  box: [1.85, 1.35, 1.6],
  view: 1.14,
  frameUp: 0.2,
  shadow: [3.45, 1.9, 0.2],
  snoutOut: 0.12,
  // A short, blunt muzzle, not a spike from the side.
  snoutLong: 0.15,
  snoutWide: 0.3,
  snoutTall: 0.24,
  noseSize: 1.25,
  // The black is one round shawl: high under the chin, low under the arms, part way down the
  // back, so it reads round from the front, the side, and the back alike.
  shawl: [0.47, -0.25, 0.32],
  // The arms rest close against the belly, not held out from it.
  armRest: 0.25,
  restOut: 1,
  // A small shoulder ball melted widely into the body, so the arm's top blends into the chest and,
  // from the side, the arm hangs from the shoulder as one soft limb, not a knob on the flank.
  shoulderBall: 0.5,
  shoulderMelt: 0.68,
  // Its shoulders keep much of each arm's ball, so a raised arm leaves a sloping shoulder behind
  // rather than a ledge, but not so much that it bulges out under the raised arm.
  socket: 0.75,
  // Each arm carries only a stub of its shoulder's cap; a longer one swings down out of the side
  // as a lump when the arm rises, since the neck's slope is so thick.
  deltoid: 0.1,
  neckBlend: 0.38,
  yoke: 0,
  // The slope from the neck is one thick, low cone, so the shoulders round over in a dome from
  // under the jaw down into the arms, from the front and the back alike, with no corners.
  neckSlope: [0.35, 2.0, 0.7],
  collarGap: 0.2,
  collarDip: 0.22,
  grown: true,
  // Its left arm waves up and well out from the sloping shoulder, clear of the head and ear, its
  // forearm bent up at the elbow so its paw rises beside its brow, palm to the viewer, while the
  // other rests at its side. The hugging arm is long from its deep pivot, so it rises at a low
  // slant and hardly stretches, and it tips a little back so from the side it rises behind the
  // face, not across it.
  waveLift: 0.5,
  waveCurl: 0.6,
  waveReach: 0.15,
  waveTwist: 0.8,
  waveAhead: -0.1,
  oneHand: true,
  // A lively wave: the shoulder barely rises and the upper arm stands about 55 to 60 degrees out
  // from upright, tipped a little back, so the armpit stays under the chin and the paw waves
  // about level with the ears' tops, palm to the viewer, its edge outside the ear from the front
  // and at 35 degrees and clear of the frame's top. From the side it waves back over the ear,
  // never over the face. The forearm does the waving from the elbow: it stands about upright at
  // the head's side and opens about 40 degrees outward, while the upper arm barely sways. The body
  // leans about 1 degree toward it, so the head does not tip its ear into the paw.
  waveLive: {
    rise: 30,
    ahead: -0.05,
    foreAhead: -0.1,
    bendIn: 43,
    bendOut: 2,
    reach: 0.3,
    lift: 0.15,
    sway: 1,
    elbowLed: true,
  },
  waveBodyLean: 0.02,
  // A white oval on the belly, clear of the arms and wholly below the shawl so its edges stay
  // round; the back, hips, and flanks are black down into the legs. The black rises up the nape
  // in an arch.
  bellyOval: [1.5, 0.86, 0.8],
  nape: [0.45, 0.3],
  // Big round ears facing forward, so they read as discs from the front.
  earR: 0.4,
  earThick: 0.18,
  earTurn: 0.25,
  earX: 0.72,
  earUp: 0.66,
  // The paw pads turn in toward the thigh at rest.
  palmIn: 1.5,
  // A tall body breathes forward: scaled up or out about the floor, it would pull its shoulders
  // away from the head and widen its hips with every breath.
  breath: [0.005, 0.005, 0.025],
  // A grown head bobs only a little with the breath.
  headBob: 0.004,
};

/** The Legend: the Adult in its outfit, framed taller and wider for the straw hat and the staff. */
// The Legend's free paw turns its pads further in, toward the thigh.
const LEGEND: PandaShape = {
  ...ADULT,
  outfit: true,
  view: 1.16,
  frameUp: 0.3,
  palmIn: 1.5,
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
