import type { Field, PigShape } from "./pigShape";
import { ELBOW_AT } from "./pigSkin";
import {
  bound,
  cross,
  dot,
  hugLine,
  mirror,
  roundCone,
  smax,
  smin,
  smooth,
  sub,
  unit,
  type Vec3,
} from "./sdfMesh";

// A pig's arms, split out of pigShape.ts: the arm's line, its distance field, and how it joins the
// body.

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

/**
 * An arm on `side` (-1 viewer's left, 1 right): a soft round arm that comes out of the body's
 * side under the cheek, bows out along the side as it comes down, and turns in across the belly,
 * tapering a little to a small split hoof that points down and in above the legs. It is one
 * smooth tube along a curve (no elbow corner), and only its shoulder melts into the body: the
 * rest lies against it as a limb of its own, with a crease all along.
 */
export function pigArm(S: PigShape, torso: Field, side: number) {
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

  const { armR, handR } = S;
  const shoulder = mirror(side, [S.shoulderX, S.shoulderY, S.shoulderZ]);
  const elbow = mirror(side, [S.elbowX, S.elbowY, S.elbowZ]);
  const guide = mirror(side, [S.wristX, S.wristY, S.wristZ]);
  const steps = S.pawR ? 16 : 12;
  // Thick at the shoulder, tapering evenly to the hand, like a drumstick. A mitten arm tapers to
  // the wrist (spread by `armTaper`) and swells again into the round paw, with no corner anywhere.
  const radius = (t: number) => {
    if (!S.pawR) return armR + (handR - armR) * t;
    const neck = 1 - S.pawLen;
    const taper = Math.min(t / neck, 1) ** S.armTaper;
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
  // A hugging arm (`hug`) instead runs straight down the side from the shoulder to the wrist as
  // seen from the side, laid `hug` of its thickness off the body all the way, its top sunk into the
  // shoulder: from the side it hangs behind the belly's front, from the front it rounds the belly.
  let points: Vec3[] = S.hug
    ? hugLine(torso, shoulder, guide, steps, (t) => {
        const out = smooth(0, 0.55, t);
        return radius(t) * (S.hug * out - 0.9 * (1 - out));
      })
    : Array.from({ length: steps + 1 }, (_, i) => bezier(shoulder, middle, paw, i / steps));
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
  const front = unit(
    cross(cross(dir, [-side * S.hoofIn, 0.4 * (1 - S.hoofIn), 1 - S.hoofIn]), dir),
  );
  const across = unit(cross(dir, front));
  // A trotter paw's two toes: blunt wedges side by side down the paw, each tapering to its tip a
  // little past the paw's round end, so it reads as a cloven hoof rather than a round mitten.
  const toes = S.toeR
    ? [-1, 1].map((k) => {
        const at = (along: number): Vec3 => [
          wrist[0] + forearm[0] * S.pawR * along + across[0] * k * S.pawR * 0.3 + front[0] * 0.02,
          wrist[1] + forearm[1] * S.pawR * along + across[1] * k * S.pawR * 0.3 + front[1] * 0.02,
          wrist[2] + forearm[2] * S.pawR * along + across[2] * k * S.pawR * 0.3 + front[2] * 0.02,
        ];
        return roundCone(at(0.15), at(0.95), S.pawR * S.toeR, S.pawR * S.toeR * 0.8);
      })
    : [];
  // A trotter paw's split: a slab through the forearm's line and the paw's front, from
  // `cleftFrom` past the wrist on, right through the paw, so the two toes part in a clear V.
  const cleft = S.cleft
    ? (x: number, y: number, z: number) => {
        const p = sub([x, y, z], wrist);
        return Math.max(Math.abs(dot(p, across)) - S.cleft, S.cleftFrom - dot(p, forearm));
      }
    : null;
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
      for (const toe of toes) d = smin(d, toe(x, y, z), 0.05);
      if (cleft) d = smax(d, -cleft(x, y, z), 0.02);
      return S.waves ? smin(d, ball(x, y, z), S.ballBlend) : d;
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
