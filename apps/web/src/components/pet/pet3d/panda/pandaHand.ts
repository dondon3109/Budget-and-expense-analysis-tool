import type { Field } from "./pandaShape";
import { ellipsoid, roundCone, smin, smooth } from "./sdfMesh";

type Vec3 = readonly [number, number, number];

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
};
/** `p` in the frame at `o` with axes `a`, `b`, `c`. */
const local = (p: Vec3, o: Vec3, a: Vec3, b: Vec3, c: Vec3) => {
  const q = sub(p, o);
  return [dot(q, a), dot(q, b), dot(q, c)] as const;
};
/** `o` moved along each axis by its amount. */
const offset = (o: Vec3, ...terms: [Vec3, number][]): Vec3 => {
  const p: [number, number, number] = [o[0], o[1], o[2]];
  for (const [axis, amount] of terms) for (let c = 0; c < 3; c += 1) p[c]! += axis[c]! * amount;
  return p;
};

/** How thick the Legend's bamboo staff is (pandaOutfit.ts), which its right paw holds. */
export const STAFF_R = 0.055;

// A standing panda's paw, like a soft vinyl toy bear's: a padded palm a little wider than the
// wrist, ending in four short round fingers in a gentle fan, with a pink pad on the palm and a
// small bean on each finger. Every length is a share of the arm's shoulder thickness, so the paw
// keeps its size for the arm on every stage.
const HAND = {
  // The palm: an egg centered `palmAt` down the hand from the wrist, `palmWide` across, `palmLong`
  // down the hand, `palmThick` through, its back rounder than its palm (`palmFlat` of its
  // thickness moves the center to the back, so the palm side is flatter).
  palmAt: 0.45,
  palmWide: 0.76,
  palmLong: 0.64,
  palmThick: 0.56,
  palmFlat: 0.06,
  // The fingers: four round buds `fingerR` thick (`fingerLong` of that down the finger), `gap`
  // apart across the hand and fanned by `fan` (radians) between neighbors, the middle two reaching
  // `fingerAt` down the hand and the outer two `arc` less, each curled `curl` toward the palm.
  fingerR: 0.235,
  fingerLong: 1.15,
  gap: 0.4,
  fan: 0.16,
  fingerAt: 1.14,
  arc: 0.12,
  curl: 0.1,
  // How wide the creases between neighboring fingers are, and the blend that melts them into the
  // palm: wide enough that each crease fades out toward the palm instead of running on as a slot.
  fingerBlend: 0.035,
  palmBlend: 0.09,
  // The pink pads: one on the palm `padWide` by `padLong`, centered `padAt` down the hand and
  // `padFlare` wider toward the fingers, and a bean `beanR` round on each finger's palm side, turned
  // `beanTurn` (radians) toward its tip.
  padAt: 0.5,
  padWide: 0.4,
  padLong: 0.3,
  padFlare: 0.22,
  beanR: 0.15,
  beanTurn: 0.3,
} as const;

/**
 * The paw at the end of an arm `size` thick at the shoulder: its wrist at `wrist`, the hand running
 * down `forearm`, its palm facing `palmHint` (made square to the hand). `distance` is its field (to
 * be melted onto the arm) and `pad` how pink a surface point with `normal` is (0 to 1).
 */
export function pandaHand(wrist: Vec3, forearm: Vec3, palmHint: Vec3, size: number) {
  const H = HAND;
  const down = forearm;
  const palm = unit(offset(palmHint, [down, -dot(palmHint, down)]));
  const across = unit(cross(down, palm));
  const palmAt = offset(wrist, [down, H.palmAt * size], [palm, -H.palmFlat * size]);
  const fingerR = H.fingerR * size;
  const fingers = [-1.5, -0.5, 0.5, 1.5].map((s) => {
    const angle = s * H.fan;
    // Down the finger, fanned out across the hand and curled a little toward the palm.
    const dir = unit(
      offset([0, 0, 0], [down, Math.cos(angle)], [across, Math.sin(angle)], [palm, H.curl]),
    );
    const side = unit(cross(palm, dir));
    const out = unit(cross(dir, side));
    const at = offset(
      wrist,
      [down, (H.fingerAt - H.arc * (Math.abs(s) - 0.5)) * size],
      [across, s * H.gap * size],
      [palm, H.curl * 0.5 * size],
    );
    return {
      points: [offset(at, [dir, fingerR * H.fingerLong])],
      // The claw leaves the fingertip curving a little further toward the palm.
      claw: { at: offset(at, [dir, fingerR * H.fingerLong]), dir: unit(offset(dir, [palm, 0.35])) },
      distance: (x: number, y: number, z: number) => {
        const [u, v, n] = local([x, y, z], at, side, dir, out);
        return ellipsoid(u, v, n, fingerR, fingerR * H.fingerLong, fingerR);
      },
      // The bean sits on the finger's palm side, turned toward its tip.
      bean: offset(
        at,
        [out, Math.cos(H.beanTurn) * fingerR],
        [dir, Math.sin(H.beanTurn) * fingerR * H.fingerLong],
      ),
      out,
    };
  });
  const padAt = offset(wrist, [down, H.padAt * size], [palm, H.palmThick * size]);

  const creaseK = H.fingerBlend * size;
  function distance(x: number, y: number, z: number) {
    const [u, v, n] = local([x, y, z], palmAt, across, down, palm);
    const hand = ellipsoid(u, v, n, H.palmWide * size, H.palmLong * size, H.palmThick * size);
    let buds = Infinity;
    for (const finger of fingers) buds = smin(buds, finger.distance(x, y, z), creaseK);
    return smin(hand, buds, H.palmBlend * size);
  }

  /** How pink the paw is at `p` on its surface, facing `normal`: the palm pad and the beans. */
  function pad(p: Vec3, normal: Vec3) {
    const facing = dot(normal, palm);
    const [u, v] = local(p, padAt, across, down, palm);
    // A rounded trapezoid, widest toward the fingers, like a bear's palm pad.
    const flare = 1 + H.padFlare * Math.min(Math.max(v / (H.padLong * size), -1), 1);
    const r = Math.hypot(u / (H.padWide * size * flare), v / (H.padLong * size));
    let pink = smooth(1.08, 0.92, r) * smooth(0.35, 0.6, facing);
    for (const finger of fingers) {
      const gap = Math.hypot(p[0] - finger.bean[0], p[1] - finger.bean[1], p[2] - finger.bean[2]);
      const bean = smooth(1.12, 0.88, gap / (H.beanR * size));
      pink = Math.max(pink, bean * smooth(0, 0.3, dot(normal, finger.out)));
    }
    return pink;
  }

  return {
    distance,
    wrap: null as Field | null,
    pad,
    /** Which way the palm faces, square to the forearm. */
    palm,
    // It grips nothing: only the grown Legend holds a staff (`pandaMitten`).
    staff: null as Vec3 | null,
    // Every finger's far points, for the arm's bounding sphere.
    tips: fingers.flatMap(({ points }) => points),
    /** Where each fingertip's surface is and which way its claw points. */
    claws: fingers.map(({ claw }) => claw),
    fingerR,
    palmAt,
    palmR: H.palmLong * size,
  };
}

/**
 * A grown panda's paw: one soft mitten running down from the wrist, `size` half as wide, a little
 * flatter than it is wide, ending in three low toe bumps with a short claw each, and on the palm
 * (`palmHint`, made square to the hand) a pad and a bean for each toe. The same shape as
 * `pandaHand`'s paw, without fingers.
 */
export function pandaMitten(wrist: Vec3, forearm: Vec3, palmHint: Vec3, size: number) {
  const down = forearm;
  const palm = unit(offset(palmHint, [down, -dot(palmHint, down)]));
  const across = unit(cross(down, palm));
  const [wide, long, thick] = [size * 0.98, size * 1.05, size * 0.74];
  const palmAt = offset(wrist, [down, size * 0.66]);
  const toeR = size * 0.36;
  const toes = [-1, 0, 1].map((k) =>
    offset(
      palmAt,
      [across, k * size * 0.55],
      [down, size * (k === 0 ? 0.72 : 0.6)],
      [palm, size * 0.08],
    ),
  );
  const claws = toes.map((toe, i) => {
    const dir = unit(offset([0, 0, 0], [down, 1], [across, (i - 1) * 0.2], [palm, 0.35]));
    return { at: offset(toe, [dir, toeR * 0.9]), dir };
  });
  const padAt = offset(palmAt, [down, -size * 0.04], [palm, thick]);
  return {
    distance(x: number, y: number, z: number) {
      const [u, v, n] = local([x, y, z], palmAt, across, down, palm);
      let d = ellipsoid(u, v, n, wide, long, thick);
      for (const [tx, ty, tz] of toes)
        d = smin(d, Math.hypot(x - tx, y - ty, z - tz) - toeR, size * 0.14);
      return d;
    },
    pad(p: Vec3, normal: Vec3) {
      const [u, v] = local(p, padAt, across, down, palm);
      const r = Math.hypot(u / (size * 0.5), v / (size * 0.42));
      let pink = smooth(1.1, 0.9, r);
      for (const toe of toes) {
        const bean = offset(toe, [palm, toeR]);
        const gap = Math.hypot(p[0] - bean[0], p[1] - bean[1], p[2] - bean[2]);
        pink = Math.max(pink, smooth(1.12, 0.88, gap / (size * 0.23)));
      }
      return pink * smooth(0.25, 0.55, dot(normal, palm));
    },
    palm,
    // It grips nothing (`pandaGrip` does).
    staff: null as Vec3 | null,
    wrap: null as Field | null,
    tips: claws.map(({ at }) => at),
    claws,
    fingerR: toeR,
    palmAt,
    palmR: long,
  };
}

/**
 * A grown panda's paw shut round its upright staff, on `side` (-1 left, 1 right), `size` half as
 * wide: the palm behind the cane and three toes wrapping round its front from the body's side to
 * the outer, one above another with the cane showing between them, so it reads as one unbroken
 * cane in a fist. `wrap` is the toes, to be melted on closely enough that they stay apart.
 */
export function pandaGrip(wrist: Vec3, side: number, size: number) {
  /** A point on the line of the staff it holds. */
  const staff: Vec3 = [wrist[0], wrist[1] - size * 0.5, wrist[2] + size * 1.1];
  const [cx, cy, cz] = staff;
  const palmAt: Vec3 = [cx, cy + size * 0.1, cz - size * 0.78];
  const toeR = 0.06;
  const round = STAFF_R + toeR * 0.75;
  /** Where a toe `up` above the staff's point lies `degrees` round the cane from the outer side. */
  const at = (up: number, degrees: number): Vec3 => {
    const a = (degrees * Math.PI) / 180;
    return [cx + side * Math.cos(a) * round, cy + up, cz + Math.sin(a) * round];
  };
  const turns = [215, 180, 140, 100, 60, 20];
  const toes = [0.14, 0, -0.14].map((up) => {
    const points = turns.map((turn) => at(up, turn));
    return {
      tip: points[points.length - 1]!,
      parts: points.slice(1).map((end, i) => roundCone(points[i]!, end, toeR, toeR)),
    };
  });
  // Each claw leaves its toe's tip out to the side and forward.
  const dir = unit([side * 0.75, -0.15, 0.55]);
  const claws = toes.map(({ tip }) => ({ at: offset(tip, [dir, toeR * 0.95]), dir }));
  return {
    distance: (x: number, y: number, z: number) =>
      ellipsoid(x - palmAt[0], y - palmAt[1], z - palmAt[2], size * 0.95, size * 1.1, size * 0.7),
    wrap: ((x, y, z) => {
      let d = Infinity;
      for (const { parts } of toes) for (const part of parts) d = Math.min(d, part(x, y, z));
      return d;
    }) as Field | null,
    // A paw round a staff shows its knuckles, not its pads.
    pad: (_p: Vec3, _normal: Vec3) => 0,
    palm: [0, 0, 1] as Vec3,
    staff: staff as Vec3 | null,
    tips: claws.map((claw) => claw.at),
    claws,
    fingerR: toeR,
    palmAt,
    palmR: size * 1.1,
  };
}
