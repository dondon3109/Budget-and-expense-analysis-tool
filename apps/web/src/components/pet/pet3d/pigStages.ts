import type { PetHatchedStage } from "@zoption/shared";

import type { LiveWavePose } from "./liveWave";
import type { Vec3 } from "./sdfMesh";

// The pig's stages: each one's proportions, which pigShape.ts builds the figure from.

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
  // Swellings melted onto the skull over `lobeBlend` (in head space): each an ellipsoid at
  // (`x`, `y`, `z`) with radii (`rx`, `ry`, `rz`), mirrored across the middle when `x` is not 0.
  // A grown pig's full cheeks, round back of the skull, and domed crown are drawn this way.
  headLobes: [] as readonly (readonly [number, number, number, number, number, number])[],
  lobeBlend: 0.2,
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
  // A swelling of the back melted in like the tummy: its middle height and depth (z) and its half
  // width, height, and depth (all 0: none).
  back: [0, 0, 0, 0, 0] as readonly [number, number, number, number, number],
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
  // A lively wave (null: the arm swings up whole to its raised pose and wags there): the path its
  // upper arm and forearm follow (see liveWave.ts), and how far the body leans toward the waving
  // arm (radians). A lively wave also grins, holds a happy squint, and keeps its feet planted.
  waveLive: null as LiveWavePose | null,
  waveBodyLean: 0,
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
  // How the mitten arm's narrowing is spread along it: 1 evenly, 2 mostly past the elbow, so the
  // upper arm stays full and the forearm narrows toward the wrist.
  armTaper: 1,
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
  // An upright bean in the panda's proportions: the head is a little over a third of its height.
  headY: 3.03,
  headScale: 0.78,
  // A deeper jaw, so the chin sits about two fifths of the way down like the panda's and the
  // cheeks fill down to the shoulders.
  headRy: 1.12,
  // A narrower skull, so the head is about as wide as the panda's. The ears sit a little higher
  // and fold outward, so from behind they stand clear of the skull rather than hugging it.
  headRx: 1.06,
  earX: 0.74,
  earUp: 0.3,
  earFoldX: 0.22,
  // The head is shaped by its form, not by lines: the jaw juts a little over the throat so a soft
  // shadow falls under it, full low cheeks stand just past the neck so the outline dips in a soft
  // notch under them, and the back of the skull and the crown round out a little.
  headLobes: [
    [0, 0.15, -0.4, 0.8, 0.6, 0.6],
    [0, 0.78, -0.1, 0.55, 0.38, 0.55],
    [0, -0.64, 0.42, 0.7, 0.38, 0.5],
    [0.6, -0.3, 0.15, 0.52, 0.42, 0.5],
  ],
  lobeBlend: 0.3,
  // A chubby bean like the panda's: the torso stands upright and the belly swells to its widest
  // low down, just above short stubby legs with a clear gap between them from the front. From the
  // side the belly bulges a little forward.
  bodyY: 1.82,
  bodyRx: 0.9,
  bodyRy: 1.02,
  bodyRz: 0.76,
  bodyTaper: 0.45,
  tummyY: 1.12,
  tummyZ: 0.42,
  tummyRx: 1.2,
  tummyRy: 0.5,
  tummyRz: 0.5,
  // A rounded back low down, so from the side the body bulges well behind the skull, like the
  // panda's, rather than running flush with it in one slab.
  back: [1.6, -0.48, 0.65, 0.6, 0.45],
  shoulderX: 0.76,
  shoulderZ: 0.12,
  yoke: [0.4, 0.15, 0.15, 0.28],
  shoulderY: 2.0,
  elbowX: 0.98,
  elbowY: 1.5,
  elbowZ: 0.35,
  // Plump arms start at the shoulders and rest against the sides of the belly (`hug`): from the
  // side each hangs at about the middle of the body's depth or a little forward, its hoof down
  // on the side of the belly. Each is a round tube, full to the elbow, its forearm narrowing to
  // about four fifths of that at the wrist so a raised arm reads as a limb, then a short dark hoof
  // cap (`hoofStart`).
  wristX: 0.88,
  wristY: 1.2,
  wristZ: 0.35,
  armR: 0.3,
  handR: 0.19,
  armTaper: 2,
  pawR: 0.2,
  hoofStart: 0.12,
  hipX: 0.55,
  hipY: 1.1,
  hipZ: 0.09,
  footX: 0.56,
  footY: 0.37,
  footZ: 0.27,
  legR: 0.42,
  footR: 0.41,
  trotter: 0.18,
  // The arm's ball melts wide into the arm, so the top of the shoulder is one rounded cap with no
  // flat cut where the arm leaves the body.
  ballBlend: 0.5,
  shoulderBlend: 0.3,
  top: 4.2,
  box: [1.85, 1.35, 1.6],
  view: 1.14,
  shadow: [3.1, 1.7, 0.17],
  // One arm waves, its upper arm out and up and its forearm curled up from the elbow to about
  // ear height beside the head; two raised arms read as hands up.
  oneHand: true,
  // A tall body breathes forward: scaled up or out about the floor, it would pull its shoulders
  // away from the head and widen its hips with every breath.
  breath: [0.005, 0.005, 0.025],
  waveLean: 0.75,
  waveCurl: 0.95,
  yokeEnd: 0.92,
  // The hooves sit on the belly, mostly forward of it, so from the side they stay behind its front.
  armRest: 0.35,
  restOut: 0.2,
  // The jaw melts into the chest and the nape into the back (`neckBack`) over narrow blends, so
  // the outline dips in a soft neck under the cheeks and behind the skull, one smooth curve with
  // no crease; the shoulders' slope (`yoke`) starts low enough that the cheeks stand past it.
  chinBlend: 0.42,
  neckBack: 0.45,
  armBow: 0.2,
  tummyBlend: 0.5,
  restFrom: 0.15,
  restOver: 0.4,
  ballR: 1.0,
  waveAhead: -1.6,
  // A rounder skull, so the crown arches instead of reading as a flat-topped block.
  headP: 2.0,
  // The belly's underside rounds into the thighs in one curve, not a shelf over the legs, and
  // from the side the rump fills into the thigh with a soft fillet, not a notch.
  legBlend: 0.2,
  // Deep haunches, narrow across, so from the side the rump and belly flow into round thighs with
  // no notch over the legs, while from the front the legs stay as wide as before.
  haunch: [0.9, 0.08, 0.3, 0.45, 0.36],
  hug: 0.05,
  // The older wave's raised pose, which the lively wave (`waveLive`) replaces for this stage.
  waveReach: 1.6,
  waveTwist: 1.6,
  waveFlex: 0.2,
  waveGrow: 0,
  waveSlim: 0.1,
  // The hooves' split faces the body, so from behind no two prongs show.
  hoofIn: 1,
  // A lively wave: the shoulder barely rises and the upper arm stands about 50 degrees out from
  // upright, tipped about 11 degrees back, and reaches about a quarter longer, so the hoof waves
  // just under eye height with the armpit under the chin. The forearm leans well back too, so
  // from the side the arm crosses only the back of the skull and the hoof sits behind the ear
  // with a clear gap, never touching it or the face. The forearm
  // does the waving: it tips a little in over the head's side and opens about 35 degrees
  // outward. The hoof rolls its split outward, so from the side only the toes' rim shows, not
  // the dark sole. The upper arm sways only a little, and the body leans about 3 degrees toward it.
  waveLive: {
    rise: 36,
    ahead: -0.2,
    foreAhead: -1.2,
    bendIn: 62,
    bendOut: 22,
    reach: 0.55,
    lift: 0.15,
    sway: 4,
    trail: 30,
    palmOut: 0.6,
  },
  waveBodyLean: 0.06,
};

/** The Legend: the Adult in its outfit, framed taller for the top hat. */
const LEGEND: PigShape = { ...ADULT, outfit: true, view: 1.2 };

export const SHAPES: Record<PetHatchedStage, PigShape> = {
  baby: BABY,
  juvenile: JUVENILE,
  adult: ADULT,
  legend: LEGEND,
};
