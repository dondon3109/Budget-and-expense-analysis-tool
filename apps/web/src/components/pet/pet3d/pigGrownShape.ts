import {
  ellipsoid,
  mirror,
  roundCone,
  smax,
  smin,
  smooth,
  sub,
  unit,
  cross,
  dot,
  type Vec3,
} from "./sdfMesh";

// The grown pig's body as distance fields: a tall, broad-shouldered pig who stands like a person,
// with a fairly small head (round cranium, full cheeks and jowls, a double chin, a big snout,
// cupped ears) on a short thick neck, a soft chest, and a big round belly over a navel. Its arms, pants, and feet are meshes of
// their own (pigGrownArm.ts, pigGrownWear.ts). Figure units: the floor is y = 0, it faces +z, and
// its crown is about 4 tall, as round and heavy as the reference.

export type Field = (x: number, y: number, z: number) => number;

/** Each shoulder's pivot (the right one): the arm turns about it, inside the vest's armhole. */
export const SHOULDER: Vec3 = [0.9, 2.98, -0.04];
export const SHOULDER_R = 0.285;
/** The arm at rest (the right one): its elbow and its wrist. */
export const ELBOW: Vec3 = [1.28, 2.4, -0.03];
export const WRIST: Vec3 = [1.4, 1.84, 0.1];
/** The head bone's pivot, at the base of the head. */
export const NECK_PIVOT: Vec3 = [0, 3.2, -0.04];
/**
 * The head and everything on it are modeled in head space, a size up and lower, and drawn
 * `HEAD_SCALE` of it: the point `HEAD_ORIGIN` lands on the neck's pivot.
 */
export const HEAD_ORIGIN: Vec3 = [0, 3.0, -0.04];
export const HEAD_SCALE = 0.8;

/** A head-space point placed on the figure, and a figure point taken into head space. */
export const fromHead = (p: Vec3): Vec3 =>
  [0, 1, 2].map((i) => NECK_PIVOT[i]! + (p[i]! - HEAD_ORIGIN[i]!) * HEAD_SCALE) as unknown as Vec3;
export const toHead = (p: Vec3): Vec3 =>
  [0, 1, 2].map((i) => HEAD_ORIGIN[i]! + (p[i]! - NECK_PIVOT[i]!) / HEAD_SCALE) as unknown as Vec3;

/** A head-space field, on the figure. */
const inHead =
  (field: Field): Field =>
  (x, y, z) => {
    const [hx, hy, hz] = toHead([x, y, z]);
    return field(hx, hy, hz) * HEAD_SCALE;
  };

export const SNOUT = { y: 3.385, z: 0.535, rx: 0.214, ry: 0.158, half: 0.128, round: 0.09 };
export const NOSTRIL = { x: 0.08, radii: [0.038, 0.06, 0.085] as Vec3 };
export const NAVEL_Y = 1.93;
const NAVEL_Z = 1.02;

/** The ears (the right one): a cupped leaf from the head's top corner, flopping out and down. */
export const EAR = {
  root: [0.37, 3.72, -0.07] as Vec3,
  tip: [1.02, 3.6, 0.0] as Vec3,
  half: 0.235,
  droop: 0.14,
  cup: 0.095,
  thick: 0.042,
};

const cranium: Field = (x, y, z) => ellipsoid(x, y - 3.55, z + 0.07, 0.475, 0.44, 0.49);
const jowls: Field = (x, y, z) => ellipsoid(x, y - 3.3, z - 0.06, 0.6, 0.34, 0.5);
const cheeks: Field = (x, y, z) =>
  ellipsoid(Math.abs(x) - 0.27, y - 3.3, z - 0.2, 0.27, 0.22, 0.27);
const chin: Field = (x, y, z) => ellipsoid(x, y - 3.1, z - 0.26, 0.3, 0.17, 0.24);
/** The soft second chin, which carries the face down into the neck. */
const dewlap: Field = (x, y, z) => ellipsoid(x, y - 2.975, z - 0.16, 0.47, 0.13, 0.35);
export const LIP: Field = (x, y, z) => ellipsoid(x, y - 3.118, z - 0.475, 0.13, 0.044, 0.078);

/** The skull with its cheeks and chins, without the snout or ears. */
export const skull = inHead((x, y, z) => {
  let d = smin(cranium(x, y, z), jowls(x, y, z), 0.2);
  d = smin(d, cheeks(x, y, z), 0.09);
  d = smin(d, chin(x, y, z), 0.1);
  d = smin(d, dewlap(x, y, z), 0.06);
  return smin(d, LIP(x, y, z), 0.025);
});

const drum: Field = (x, y, z) => {
  const sx = (x * SNOUT.ry) / SNOUT.rx;
  const sy = y - SNOUT.y;
  const q = Math.sqrt(sx * sx + sy * sy) - SNOUT.ry + SNOUT.round;
  const w = Math.abs(z - SNOUT.z) - SNOUT.half + SNOUT.round;
  return Math.min(Math.max(q, w), 0) + Math.hypot(Math.max(q, 0), Math.max(w, 0)) - SNOUT.round;
};
const nostrilHead: Field = (x, y, z) =>
  ellipsoid(
    Math.abs(x) - NOSTRIL.x,
    y - SNOUT.y - 0.004,
    z - SNOUT.z - SNOUT.half - 0.012,
    ...NOSTRIL.radii,
  );
export const nostril = inHead(nostrilHead);
export const snout = inHead((x, y, z) => smax(drum(x, y, z), -nostrilHead(x, y, z), 0.022));

/** The ear on `side`: its root and field, and how far inside its hollow a surface point is. */
export function ear(side: number) {
  const root = mirror(side, EAR.root);
  const along = sub(mirror(side, EAR.tip), root);
  const length = Math.hypot(...along);
  const a = unit(along);
  const toward: Vec3 = [side * 0.14, 0.1, 1];
  const k = dot(toward, a);
  const w = unit([toward[0] - a[0] * k, toward[1] - a[1] * k, toward[2] - a[2] * k]);
  // Up across the ear, whichever side it is on.
  const up = cross(w, a);
  const v: Vec3 = up[1] < 0 ? [-up[0], -up[1], -up[2]] : up;
  /** A point in the ear's frame: along it, up across it, out of its face, and its outline. */
  const local = (x: number, y: number, z: number) => {
    const p: Vec3 = [x - root[0], y - root[1], z - root[2]];
    const s = dot(p, a) / length;
    const t = Math.min(Math.max((s - 0.34) / 0.66, -1), 1);
    const half = EAR.half * Math.max(1 - t * t, 0) ** 0.75;
    const middle = -EAR.droop * s * s;
    const over = dot(p, v) - middle;
    const past = Math.max(s - 1, -s) * length;
    const outline = Math.max(Math.abs(over) - half, past);
    // The cup: both edges curl forward, more where the ear is broad.
    const curl = EAR.cup * Math.min((over / EAR.half) ** 2, 1.3);
    return { depth: dot(p, w) - curl, outline, s };
  };
  const center: Vec3 = [
    (root[0] + side * EAR.tip[0]) / 2,
    (root[1] + EAR.tip[1]) / 2,
    (root[2] + EAR.tip[2]) / 2,
  ];
  const distance: Field = (x, y, z) => {
    const far = Math.sqrt((x - center[0]) ** 2 + (y - center[1]) ** 2 + (z - center[2]) ** 2) - 0.5;
    if (far > 0.1) return far;
    const { depth, outline, s } = local(x, y, z);
    // Thicker at the root and along the rim, like a soft rolled edge.
    const thick = EAR.thick + 0.035 * smooth(0.45, 0, s) + 0.012 * smooth(-0.07, 0, outline);
    // The curl steepens the surface, so the depth is scaled back to stay a distance bound.
    return smax(Math.abs(depth) * 0.75 - thick, outline * 0.9, 0.05) * 0.85;
  };
  return {
    side,
    root: fromHead(root),
    distance: inHead(distance),
    /** How much of the darker inside shows at a surface point. */
    inner(x: number, y: number, z: number) {
      const { depth, outline, s } = local(...toHead([x, y, z]));
      return smooth(-0.03, -0.075, outline) * smooth(0.0, 0.025, depth) * smooth(0.12, 0.3, s);
    },
  };
}

const neck = roundCone([0, 2.9, -0.05], [0, 3.25, 0.0], 0.5, 0.44);
const chest: Field = (x, y, z) => ellipsoid(x, y - 2.76, z + 0.02, 0.85, 0.52, 0.56);
const back: Field = (x, y, z) => ellipsoid(x, y - 2.5, z + 0.2, 0.8, 0.72, 0.5);
const belly: Field = (x, y, z) => ellipsoid(x, y - 2.15, z - 0.2, 0.8, 0.7, 0.88);
const pelvis: Field = (x, y, z) => ellipsoid(x, y - 1.6, z - 0.0, 0.8, 0.45, 0.6);
const pec: Field = (x, y, z) => ellipsoid(Math.abs(x) - 0.3, y - 2.82, z - 0.42, 0.3, 0.18, 0.2);
const slopes = [-1, 1].map((side) =>
  roundCone(mirror(side, [0.3, 3.15, -0.1]), mirror(side, SHOULDER), 0.24, SHOULDER_R - 0.065),
);
const navel: Field = (x, y, z) => ellipsoid(x, y - NAVEL_Y, z - NAVEL_Z, 0.034, 0.044, 0.06);

/** The neck, shoulders, chest, and belly, down into the pants. */
export const torso: Field = (x, y, z) => {
  let d = smin(chest(x, y, z), back(x, y, z), 0.2);
  d = smin(d, belly(x, y, z), 0.2);
  d = smin(d, pelvis(x, y, z), 0.18);
  d = smin(d, pec(x, y, z), 0.1);
  d = smin(d, smin(slopes[0]!(x, y, z), slopes[1]!(x, y, z), 0.12), 0.2);
  d = smin(d, neck(x, y, z), 0.14);
  d = smax(d, -navel(x, y, z), 0.035);
  // Open below, inside the pants.
  return smax(d, 1.32 - y, 0.05);
};
