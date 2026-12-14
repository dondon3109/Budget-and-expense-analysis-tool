import * as THREE from "three";

import { bound, cross, mirror, sub, unit, type Vec3 } from "./sdfMesh";
import { grownArm, grownLeg } from "./panda/grownLimbs";
import { buildModel, type Figure, type Field, type PandaModel } from "./panda/pandaShape";
import { SHAPES } from "./panda/pandaStages";
import { pigPalette, type Palette } from "./panda/pigMaterial";
import { ARM_L, BODY, EAR_L, LEG_L, LEG_R } from "./panda/pigSkin";
import { ellipsoid, roundCone, smax, smin, smooth } from "./panda/sdfMesh";

// The grown pig (Adult): a plush standing piggy, built and rigged like the grown panda
// (panda/pandaGrown.ts), so it shares its one-skin arms, short armpit, and wave. A wide cheeked
// head runs into sloping shoulders with no neck, a round snout stands on the face, soft ears fold
// over at their tips, the arms end in split trotters, the belly is a smooth pear, two short legs
// end in rounded feet flat on the floor, and a curly tail springs from the rump. Modeled straight
// in figure units (the floor is y = 0, and it stands about 4 tall).

/** The head: a round crown, its cheeks only a little wider, so they run into the shoulders. */
const CROWN = { y: 3.33, rx: 0.95, ry: 0.72, rz: 0.75 };
const CHEEKS = { y: 3.02, z: 0.14, rx: 1.02, ry: 0.54, rz: 0.63, blend: 0.34 };
/** The snout: a short round drum, wider than tall, standing out of the lower face. */
const SNOUT = { y: 3.05, z: 0.84, rx: 0.3, ry: 0.22, half: 0.14, round: 0.1 };
const NOSTRIL = { x: 0.108, radii: [0.047, 0.076, 0.075] as Vec3 };
/**
 * Each ear (the right one): a thick soft leaf from its root on the head's top corner up to a fold,
 * its rounded tip flopping forward and out. It is turned partly to the side, so it still shows its
 * face in profile.
 */
const EAR = {
  root: [0.58, 3.74, -0.06] as Vec3,
  fold: [1.08, 4.3, -0.08] as Vec3,
  tip: [1.3, 3.92, 0.28] as Vec3,
  rootR: 0.31,
  tipR: 0.1,
  thick: 0.52,
  turn: [0.65, 0.3, 0.7] as Vec3,
};

/** The torso: a round pear, its belly swelling low down and running softly into the legs. */
const BELLY = { y: 1.37, z: 0.03, rx: 0.99, ry: 0.93, rz: 0.82 };
const POT = { y: 1.34, z: 0.24, rx: 0.8, ry: 0.76, rz: 0.68, blend: 0.3 };
const CHEST = { y: 2.06, z: 0.03, rx: 0.89, ry: 0.74, rz: 0.69, blend: 0.45 };
/** The lighter oval on the tummy, seen from the front. */
const TUMMY = { y: 1.45, rx: 0.6, ry: 0.66 };
/** A slope from under each cheek to each shoulder's pivot, so there is no neck. */
const SLOPE = { from: [0.54, 2.66, -0.05] as Vec3, r: 0.46, to: 0.35, blend: 0.36 };
/** The raised shoulder's slope: low and slim, so no hump stands over the arm. */
const CREST = { from: [0.5, 2.56, -0.04] as Vec3, r: 0.36 };
const ARM = {
  pivot: [0.75, 2.19, -0.03] as Vec3,
  bow: [1.34, 1.94, -0.02] as Vec3,
  // Far enough out that the arm hangs clear of the belly: where they touch, the skin would web.
  wrist: [1.41, 1.27, 0.06] as Vec3,
  rootR: 0.36,
  midR: 0.3,
  wristR: 0.245,
  paw: 0.262,
  rootBlend: 0.28,
  blend: 0.045,
  steps: 12,
  curved: true,
};
/** How far each trotter's sole turns in from facing forward (radians), unseen at rest. */
const PALM_IN = 1.2;
const LEG = {
  hip: [0.48, 0.95, -0.04] as Vec3,
  ankle: [0.54, 0.34, 0.02] as Vec3,
  hipR: 0.43,
  ankleR: 0.31,
  foot: [0.575, 0.19, 0.24] as Vec3,
  footRadii: [0.355, 0.235, 0.53] as Vec3,
  haunch: [0.44, 0.97, -0.1] as Vec3,
  haunchRadii: [0.38, 0.47, 0.45] as Vec3,
  footBlend: 0.22,
  blend: 0.28,
};
/**
 * The corkscrew tail: a stem out of the low back and a loop and a quarter, its plane turned partly
 * to the side so the curl shows as a loop from three quarters and from the side.
 */
const TAIL = {
  from: [0, 1.22, -0.74] as Vec3,
  back: unit([-0.8, 0, -0.6]),
  stem: 0.33,
  loop: 0.19,
  drift: 0.14,
  turns: 1.15,
  rootR: 0.115,
  tipR: 0.065,
};
/** How high the dark trotters reach up the feet. */
const TROTTER = 0.17;
/** How wide the head's blend into the body is. */
const NECK = 0.34;
/** Fills the hollow at the nape, so the back of the head runs into the back in one line. */
const NAPE = { y: 2.56, z: -0.2, rx: 0.7, ry: 0.55, rz: 0.52, blend: 0.3 };

const EYE = { x: 0.45, y: 3.36 };
/** The face's size next to the Baby's, for the eyes, the blush, and the mouth's line. */
const SCALE = 0.76;

const skull: Field = (x, y, z) =>
  smin(
    ellipsoid(x, y - CROWN.y, z, CROWN.rx, CROWN.ry, CROWN.rz),
    ellipsoid(x, y - CHEEKS.y, z - CHEEKS.z, CHEEKS.rx, CHEEKS.ry, CHEEKS.rz),
    CHEEKS.blend,
  );

const drum: Field = (x, y, z) => {
  const sx = (x * SNOUT.ry) / SNOUT.rx;
  const sy = y - SNOUT.y;
  const q = Math.sqrt(sx * sx + sy * sy) - SNOUT.ry + SNOUT.round;
  const w = Math.abs(z - SNOUT.z) - SNOUT.half + SNOUT.round;
  return Math.min(Math.max(q, w), 0) + Math.hypot(Math.max(q, 0), Math.max(w, 0)) - SNOUT.round;
};
const nostril: Field = (x, y, z) =>
  ellipsoid(
    Math.abs(x) - NOSTRIL.x,
    y - SNOUT.y - 0.005,
    z - SNOUT.z - SNOUT.half - 0.01,
    ...NOSTRIL.radii,
  );
const snout: Field = (x, y, z) => smax(drum(x, y, z), -nostril(x, y, z), 0.03);

const tailPoints: Vec3[] = Array.from({ length: 19 }, (_, i) => {
  const t = i / 18;
  // The stem stands out of the rump first, so the whole loop clears the body.
  const a = Math.max((t - 0.25) / 0.75, 0) * TAIL.turns * Math.PI * 2;
  const r = TAIL.loop;
  const out = TAIL.stem * Math.min(t / 0.25, 1) + r * Math.sin(a);
  const aside = TAIL.drift * t;
  return [
    TAIL.from[0] + TAIL.back[0] * out + TAIL.back[2] * aside,
    TAIL.from[1] + r * (1 - Math.cos(a)),
    TAIL.from[2] + TAIL.back[2] * out - TAIL.back[0] * aside,
  ];
});
const tailParts = tailPoints.slice(1).map((end, i) => {
  const radius = (k: number) => TAIL.rootR + (TAIL.tipR - TAIL.rootR) * (k / 18);
  return roundCone(tailPoints[i]!, end, radius(i), radius(i + 1));
});
const tailBound = bound(
  tailPoints,
  tailPoints.map(() => TAIL.rootR),
);
const tail: Field = (x, y, z) => {
  const [cx, cy, cz] = tailBound.center;
  const far = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - tailBound.reach;
  if (far > 0.1) return far;
  let d = Infinity;
  for (const part of tailParts) d = Math.min(d, part(x, y, z));
  return d;
};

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
    0.03,
  );

const slopes = [-1, 1].map((side) =>
  roundCone(mirror(side, SLOPE.from), mirror(side, ARM.pivot), SLOPE.r, SLOPE.to),
);
const nape: Field = (x, y, z) => ellipsoid(x, y - NAPE.y, z - NAPE.z, NAPE.rx, NAPE.ry, NAPE.rz);
/** The body with its shoulders; the two slopes meet under the chin without a crease. */
const trunk: Field = (x, y, z) =>
  smin(
    smin(torso(x, y, z), smin(slopes[0]!(x, y, z), slopes[1]!(x, y, z), 0.3), SLOPE.blend),
    nape(x, y, z),
    NAPE.blend,
  );
/** What a raised arm is melted onto: all but the resting shoulders, the neck filled as at rest. */
const underArm: Field = (x, y, z) =>
  smin(smin(torso(x, y, z), nape(x, y, z), NAPE.blend), skull(x, y, z), NECK);

/**
 * A trotter `size` half as wide at the end of the arm: a rounded stub with two blunt toes side by
 * side, parted across the palm (`palmHint`, made square to the hand).
 */
function trotter(wrist: Vec3, forearm: Vec3, palmHint: Vec3, size: number) {
  const along = palmHint[0] * forearm[0] + palmHint[1] * forearm[1] + palmHint[2] * forearm[2];
  const palm = unit(sub(palmHint, [forearm[0] * along, forearm[1] * along, forearm[2] * along]));
  const across = unit(cross(forearm, palm));
  const at = (down: number, over = 0): Vec3 => [
    wrist[0] + forearm[0] * down * size + across[0] * over * size,
    wrist[1] + forearm[1] * down * size + across[1] * over * size,
    wrist[2] + forearm[2] * down * size + across[2] * over * size,
  ];
  const stub = roundCone(at(-0.5), at(0.55), size * 0.78, size * 0.84);
  const toes = [-1, 1].map((k) =>
    roundCone(at(0.55, k * 0.36), at(1.18, k * 0.44), size * 0.56, size * 0.44),
  );
  const palmAt = at(0.65);
  return {
    across,
    distance: (x: number, y: number, z: number) =>
      smin(stub(x, y, z), smin(toes[0]!(x, y, z), toes[1]!(x, y, z), size * 0.08), size * 0.25),
    palm,
    // It holds nothing, and its color comes from the hoof field, not a pad.
    staff: null as Vec3 | null,
    wrap: null as Field | null,
    pad: (_p: Vec3, _normal: Vec3) => 0,
    tips: [-1, 1].map((k) => at(1.18, k * 0.44)),
    claws: [],
    fingerR: size * 0.44,
    palmAt,
    palmR: size * 1.1,
  };
}

/** The ear on `side`, a chain of flattened cones along its curve so it folds in one smooth line. */
function ear(side: number) {
  const steps = 12;
  const [a, b, c] = [EAR.root, EAR.fold, EAR.tip].map((p) => mirror(side, p)) as [Vec3, Vec3, Vec3];
  const points = Array.from({ length: steps + 1 }, (_, i): Vec3 => {
    const t = i / steps;
    const u = 1 - t;
    const at = (k: 0 | 1 | 2) => u * u * a[k] + 2 * u * t * b[k] + t * t * c[k];
    return [at(0), at(1), at(2)];
  });
  // Widest a little way up, narrowing to a soft point.
  const radius = (t: number) =>
    EAR.rootR + 0.05 * Math.sin(Math.PI * Math.min(t * 1.6, 1)) - (EAR.rootR - EAR.tipR) * t ** 2;
  const facing = unit(mirror(side, EAR.turn));
  const width = unit(cross(sub(points[2]!, points[0]!), facing));
  const segments = points.slice(1).map((end, i) => {
    const start = points[i]!;
    const axis = sub(end, start);
    const normal = unit(cross(width, axis));
    const cone = roundCone(start, end, radius(i / steps), radius((i + 1) / steps));
    // Squashed toward its own middle plane, so the ear is a leaf, not a horn.
    return (x: number, y: number, z: number) => {
      const off =
        (x - start[0]) * normal[0] + (y - start[1]) * normal[1] + (z - start[2]) * normal[2];
      const extra = off * (1 / EAR.thick - 1);
      return cone(x + normal[0] * extra, y + normal[1] * extra, z + normal[2] * extra) * EAR.thick;
    };
  });
  const whole = bound(
    points,
    points.map((_, i) => radius(i / steps)),
  );
  return {
    facing,
    root: a,
    bound: whole,
    distance: (x: number, y: number, z: number) => {
      let d = Infinity;
      for (const segment of segments) d = smin(d, segment(x, y, z), 0.03);
      return d;
    },
  };
}

function figure(): Figure {
  const hands: ReturnType<typeof trotter>[] = [];
  const arms = [-1, 1].map((side) =>
    grownArm(side, ARM, CREST, (wrist, forearm) => {
      const palm = mirror(side, [-Math.sin(PALM_IN), 0, Math.cos(PALM_IN)]);
      const hand = trotter(wrist, forearm, palm, ARM.paw);
      hands.push(hand);
      return hand;
    }),
  );
  // The arm it waves.
  arms[0]!.limb.body = underArm;
  const legs = [grownLeg(-1, LEG), grownLeg(1, LEG)];
  const ears = [ear(-1), ear(1)];
  const parts = [
    ...legs.map(({ bound: b, distance }) => ({ bound: b, distance, blend: LEG.blend })),
    ...ears.map(({ bound: b, distance }) => ({ bound: b, distance, blend: 0.09 })),
  ];
  const head = skull;

  const distance: Field = (x, y, z) => {
    let d = smin(trunk(x, y, z), head(x, y, z), NECK);
    for (const { bound: b, distance: part, blend } of parts) {
      // Far points skip a part's exact distance.
      const [cx, cy, cz] = b.center;
      if (Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - b.reach < d + 0.08 + blend)
        d = smin(d, part(x, y, z), blend);
    }
    if (z > 0.3) d = smax(smin(d, drum(x, y, z), 0.06), -nostril(x, y, z), 0.03);
    for (const { bound: b, joined } of arms) {
      const [cx, cy, cz] = b.center;
      if (Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - b.reach < d + ARM.rootBlend)
        d = joined(d, x, y, z);
    }
    return d;
  };

  /** The dark hoof color: each trotter's end on the arms, and the bottom of each foot. */
  function black([x, y, z]: Vec3, d: Float64Array, nearest: number): number {
    let amount = 0;
    arms.forEach((arm, side) => {
      const onArm = smooth(0.04, 0, d[ARM_L + side]! - nearest);
      if (onArm <= 0) return;
      const past =
        (x - arm.wrist[0]) * arm.forearm[0] +
        (y - arm.wrist[1]) * arm.forearm[1] +
        (z - arm.wrist[2]) * arm.forearm[2];
      amount = Math.max(amount, onArm * smooth(0.04, 0.14, past));
    });
    const low = smooth(TROTTER + 0.035, TROTTER - 0.035, y);
    const onLeg = smooth(0.06, 0.02, Math.min(d[LEG_L]!, d[LEG_R]!) - nearest);
    if (d[BODY]! > 0.05) amount = Math.max(amount, low * onLeg);
    return amount;
  }

  return {
    arms,
    legs,
    ears,
    trunk,
    head,
    snout,
    // The nostrils take the figure's "nose" color.
    nose: nostril,
    distance,
    face: {
      eye: EYE,
      // Thick enough to read small, and set into the face so no dark speck floats in profile.
      smile: { y: 2.76, halfWidth: 0.14, lineHalfWidth: 0.2, radius: 0.019, sink: 0.012 },
      blush: { x: 0.68, y: 3.0, radius: 0.31, shade: 0.6 },
      scale: SCALE,
      grown: true,
    },
    pivots: {
      head: [0, 2.66, 0],
      ears: [ears[0]!.root, ears[1]!.root],
      snout: [0, SNOUT.y, SNOUT.z],
      legs: [mirror(-1, LEG.hip), LEG.hip],
    },
    noseBead: null,
    claws: [],
    black,
    // The inside of each ear, turned to the viewer, warms to the cheeks' blush.
    solePad([x, y, z], normal, d, nearest) {
      let pink = 0;
      ears.forEach((ear, side) => {
        const onEar = smooth(0.04, 0, d[EAR_L + side]! - nearest);
        const facing =
          normal[0] * ear.facing[0] + normal[1] * ear.facing[1] + normal[2] * ear.facing[2];
        const up = smooth(0.12, 0.3, Math.hypot(x - ear.root[0], y - ear.root[1], z - ear.root[2]));
        pink = Math.max(pink, onEar * up * smooth(0.45, 0.85, facing) * 0.75);
      });
      return pink;
    },
    tummy([x, y, z], d, nearest) {
      const oval = Math.hypot(x / TUMMY.rx, (y - TUMMY.y) / TUMMY.ry);
      // On the belly only, never on an arm in front of it.
      return (
        smooth(1.12, 0.88, oval) * smooth(0.3, 0.6, z) * smooth(0.05, 0.01, d[BODY]! - nearest)
      );
    },
    // Each trotter's split: down the middle of an arm's end, and down each foot's front.
    split([x, y, z], normal, d) {
      const side = x < 0 ? 0 : 1;
      const arm = arms[side]!;
      if (d[ARM_L + side]! < 0.03 && d[BODY]! > 0.03) {
        const { across, palm } = hands[side]!;
        const facing = Math.max(
          normal[0] * palm[0] + normal[1] * palm[1] + normal[2] * palm[2],
          normal[2],
        );
        return [
          (x - arm.wrist[0]) * across[0] +
            (y - arm.wrist[1]) * across[1] +
            (z - arm.wrist[2]) * across[2],
          smooth(0.1, 0.5, facing),
        ];
      }
      return [x - legs[side]!.foot[0], y < TROTTER + 0.05 ? smooth(0.1, 0.5, normal[2]) : 0];
    },
  };
}

/** The grown pig's framing and wave: the panda's, with what differs. */
const STAGE = {
  ...SHAPES.adult,
  view: 1.14,
  frameUp: 0.2,
  top: 4.6,
  // Coarser than the panda's: the pig has more small parts to evaluate, and its one color hides
  // the grid.
  cell: 0.029,
  shadow: [3.1, 1.8, 0.15] as Vec3,
  // Less of a lean than the panda's: on one color, the neck creases where the head tips off it.
  waveBodyLean: 0.02,
  // The panda's wave, the arm out a little further and bent less in, so the trotter clears the
  // pig's wider cheeks.
  waveLive: {
    ...SHAPES.adult.waveLive!,
    rise: 14,
    bendIn: 66,
    bendOut: 26,
    reach: 0.22,
    // Up well in front, so the forearm passes level toward the viewer, never out to the side.
    tuck: { out: 0.4, up: 0.75, ahead: 0.8 },
  },
};

/**
 * The pig's clay palette with the grown figures' plush finish: a fine grain over the surface, a
 * lighter tummy, and eyes big enough for its face.
 */
export function grownPigPalette(body: string): Palette {
  const tummy = `#${new THREE.Color(body).lerp(new THREE.Color("#FFF6EE"), 0.5).getHexString()}`;
  return { ...pigPalette(body), fur: 0.12, tummy, eyeSize: 1.35 };
}

let model: PandaModel | null = null;

/** The grown pig, built once per page. */
export function grownPigModel(): PandaModel {
  model ??= buildModel(STAGE, figure());
  return model;
}
