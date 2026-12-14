import * as THREE from "three";

import { pigColors, type Palette } from "./panda/pigMaterial";
import { BODY } from "./panda/pigSkin";
import { roundCone, smin, smooth } from "./panda/sdfMesh";
import type { Vec3 } from "./sdfMesh";

// The grown pig's waving arm. No blend of bone turns carries one skin from the hang to the wave: the
// elbow knots, the paw turns end on, and the skin drags the cheek with it. So while it waves, the
// skin's own arm is laid flat on the flank and the arm is drawn apart: one tapered curve swept from
// the shoulder to the trotter. The skin then swells up round its root, so the two join with no edge.

type Field = (x: number, y: number, z: number) => number;

export interface SoftArm {
  (skin: THREE.SkinnedMesh, palette: Palette): PosedArm;
}

export interface PosedArm {
  mesh: THREE.Mesh;
  /**
   * Draws the wave at `fold` (0 hanging as at rest, 1 up), `up` the shoulder's spring, the upper
   * arm's sway `wag`, the forearm's swing `follow`, and the body's breathing `scale`.
   */
  pose(fold: number, up: number, wag: number, follow: number, scale: THREE.Vector3): Lay | null;
}

/**
 * Moves a point on the body's surface up onto the waving arm's root where the root now covers it,
 * turning `normal` with it, so what is worn over the shoulder stays on top.
 */
export type Lay = (p: THREE.Vector3, normal: THREE.Vector3) => void;

/** The arm it replaces (the right one; this draws its mirror on the left). */
export interface SoftArmShape {
  pivot: Vec3;
  bow: Vec3;
  wrist: Vec3;
  rootR: number;
  midR: number;
  wristR: number;
}

/**
 * The raised arm's bend and wrist (right side): out low from the shoulder, then up, its trotter at
 * the height of the eyes and ears and clear of the head. `root`, `mid`, and `end` are how thick
 * it is at the shoulder, the bend, and the wrist, more tapered than at rest.
 */
const RAISED = {
  bow: [1.56, 2.19, 0.08] as Vec3,
  wrist: [1.83, 2.9, 0.1] as Vec3,
  lift: 0.08,
  root: 0.43,
  mid: 0.325,
  end: 0.23,
};
/** How far the forearm swings each way, and the upper arm with it (radians). */
const SWING = 0.17;
const SWAY = 0.05;
/** How far the elbow drops on the way up, so the arm never passes through a level bar (radians). */
const DIP = 0.65;
/** How far the forearm leans out while the upper arm is still on its way (radians). */
const REACH = 0.65;
/** How far the trotter reaches past the wrist, and how round it is there. */
const PAW = { length: 0.36, radius: 0.275 };
/** How widely the skin swells round the arm's root, and the heights it fades out between. */
const MELT = { width: 0.26, low: 2.4, high: 2.72 };
/** The fillet's width at height `y`, narrowing to nothing before it can climb the cheek. */
const melt = (y: number) => MELT.width * smooth(MELT.high, MELT.low, y);
/** Which way the trotter's split faces while it hangs: turned in, as the other one is. */
const PALM_REST = new THREE.Vector3(0.93, 0, 0.36);
const RINGS = { cap: 6, arm: 28, paw: 16, round: 36 };
/** How many straight cones stand in for the curve when measuring the distance to it. */
const PIECES = 10;

/** The slope of `field` at a point, into `out`. */
function slope(field: Field, x: number, y: number, z: number, out: THREE.Vector3) {
  const h = 0.003;
  const d = field(x, y, z);
  out.set(field(x + h, y, z) - d, field(x, y + h, z) - d, field(x, y, z + h) - d);
  return out.divideScalar(h);
}

/** Moves `p` along `field`'s slope until the field there is `level`. */
function settle(field: Field, p: THREE.Vector3, level: number, steps: number) {
  const g = new THREE.Vector3();
  for (let i = 0; i < steps; i += 1) {
    const d = field(p.x, p.y, p.z) - level;
    if (Math.abs(d) < 0.001) break;
    slope(field, p.x, p.y, p.z, g);
    // A short step at most: where two shapes melt the slope flattens and would fling it off.
    p.addScaledVector(g, -Math.min(Math.max(d, -0.06), 0.06) / Math.max(g.lengthSq(), 0.3));
  }
}

/**
 * The skin with its left arm flattened onto `body` (the figure without it), just under the surface
 * and painted as plain skin, so the arm drawn apart leaves no second one behind. Returns what
 * swaps it in and out, and each frame swells it round the drawn arm's root (`arm`).
 */
function flattened(
  skin: THREE.SkinnedMesh,
  body: Field,
  restArm: Field,
  shoulder: THREE.Vector3,
  color: THREE.Color,
) {
  const geometry = skin.geometry;
  const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
  const names = ["position", "normal", "color", "hoof", "crease", "skinIndex", "skinWeight"];
  // Copies of its own: the skin's arrays are the model's, shared by every mount, and one disposed
  // mid-wave would leave the next without its arm.
  for (const name of names) geometry.setAttribute(name, geometry.getAttribute(name).clone());
  const attributes = names.map((name) => geometry.getAttribute(name) as THREE.BufferAttribute);
  const rest = attributes.map((a) => a.array.slice());
  const flat = attributes.map((a) => a.array.slice());
  const [position, normal, tint, hoof, crease, index, weight] = flat;
  const p = new THREE.Vector3();
  const g = new THREE.Vector3();
  // The vertices that may swell round the root: the flank and shoulder, not the head.
  const near: number[] = [];
  for (let v = 0; v < positions.count; v += 1) {
    p.fromBufferAttribute(positions, v);
    if (p.x >= 0) continue;
    const outside = restArm(p.x, p.y, p.z) <= 0.35 && body(p.x, p.y, p.z) >= 0.004;
    if (outside) {
      settle(body, p, -0.008, 12);
      p.toArray(position!, v * 3);
      slope(body, p.x, p.y, p.z, g)
        .normalize()
        .toArray(normal!, v * 3);
      color.toArray(tint!, v * 3);
      hoof!.fill(0, v * 3, v * 3 + 3);
      crease!.fill(0, v * 3, v * 3 + 3);
    }
    if (p.y < MELT.high && p.distanceTo(shoulder) < 1.2) near.push(v);
    // Only the flattened arm leaves its bones: the chin and cheek must keep following the head.
    if (!outside) continue;
    index!.set([BODY + 1, 0, 0, 0], v * 4);
    weight!.set([1, 0, 0, 0], v * 4);
  }
  let shown = rest;
  const [positionNow, normalNow] = attributes as [THREE.BufferAttribute, THREE.BufferAttribute];
  return {
    swap(on: boolean) {
      const next = on ? flat : rest;
      if (next === shown) return;
      shown = next;
      attributes.forEach((attribute, i) => {
        attribute.array.set(next[i]!);
        attribute.needsUpdate = true;
      });
    },
    /** Melts the flank into `arm`, as the resting arm's skin runs into it. */
    swell(arm: Field) {
      for (const v of near) {
        p.fromArray(position!, v * 3);
        g.fromArray(normal!, v * 3);
        const width = melt(p.y);
        // Skin the arm has swallowed stays put: dragged out to its surface it would stand up as a spur.
        const gap = width > 0.01 ? arm(p.x, p.y, p.z) : Infinity;
        if (gap < width && gap > -0.25 * width) {
          const joined: Field = (x, y, z) => smin(body(x, y, z), arm(x, y, z), width);
          settle(joined, p, 0, 6);
          // Where only the arm is left the skin dips under it, so it ends unseen.
          const under = smooth(width * 0.4, width, body(p.x, p.y, p.z));
          slope(joined, p.x, p.y, p.z, g).normalize();
          p.addScaledVector(g, -0.015 * under);
        }
        positionNow.setXYZ(v, p.x, p.y, p.z);
        normalNow.setXYZ(v, g.x, g.y, g.z);
      }
      positionNow.needsUpdate = true;
      normalNow.needsUpdate = true;
    },
  };
}

/** The grown pig's waving arm in place of `shape`, its root melted onto `body`. */
export function softArm(shape: SoftArmShape, body: Field): SoftArm {
  const left = (p: Vec3) => new THREE.Vector3(-p[0], p[1], p[2]);
  const pivot = left(shape.pivot);
  // The arm's two straight runs, out to the bend and on to the wrist, at rest and raised.
  const runs = (bow: Vec3, wrist: Vec3) => {
    const upper = left(bow).sub(pivot);
    const fore = left(wrist).sub(left(bow));
    return [upper, fore].map((run) => ({
      angle: Math.atan2(run.y, -run.x),
      length: Math.hypot(run.x, run.y),
      z: run.z,
    })) as [Run, Run];
  };
  interface Run {
    angle: number;
    length: number;
    z: number;
  }
  const rest = runs(shape.bow, shape.wrist);
  const raised = runs(RAISED.bow, RAISED.wrist);
  /** How thick the arm is at `t` along it, raised by a share `k`. */
  const radius = (t: number, k: number) => {
    const root = THREE.MathUtils.lerp(shape.rootR, RAISED.root, k);
    const mid = THREE.MathUtils.lerp(shape.midR, RAISED.mid, k);
    const end = THREE.MathUtils.lerp(shape.wristR, RAISED.end, k);
    return t < 0.5 ? root + (mid - root) * t * 2 : mid + (end - mid) * (t * 2 - 1);
  };

  return (skin, palette) => {
    // Plain skin: no snout, nostril, or blush.
    const color = new THREE.Color().fromArray(pigColors(new Float32Array(3), palette));
    const restCurve = new THREE.QuadraticBezierCurve3(pivot, left(shape.bow), left(shape.wrist));
    const restArm: Field = (x, y, z) => {
      let d = Infinity;
      for (let i = 0; i <= 12; i += 1) {
        const at = restCurve.getPoint(i / 12);
        d = Math.min(d, Math.hypot(x - at.x, y - at.y, z - at.z) - radius(i / 12, 0));
      }
      // The trotter's end, past the wrist.
      const end = restCurve
        .getTangent(1)
        .multiplyScalar(PAW.length * 0.7)
        .add(restCurve.v2);
      return Math.min(d, Math.hypot(x - end.x, y - end.y, z - end.z) - PAW.radius);
    };
    const flatten = flattened(skin, body, restArm, pivot, color);

    const rings = RINGS.cap + RINGS.arm + RINGS.paw;
    const columns = RINGS.round + 1;
    const count = (rings + 1) * columns;
    const geometry = new THREE.BufferGeometry();
    const attribute = (name: string) => {
      const a = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
      geometry.setAttribute(name, a);
      return a;
    };
    const position = attribute("position");
    const normal = attribute("normal");
    const tint = attribute("color");
    const hoof = attribute("hoof");
    attribute("crease");
    for (let v = 0; v < count; v += 1) color.toArray(tint.array, v * 3);
    const indices: number[] = [];
    for (let j = 0; j < rings; j += 1)
      for (let i = 0; i < RINGS.round; i += 1) {
        const a = j * columns + i;
        const b = a + columns;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, skin.material);
    mesh.visible = false;
    mesh.castShadow = true;
    mesh.frustumCulled = false;

    const root = new THREE.Vector3();
    const bow = new THREE.Vector3();
    const wrist = new THREE.Vector3();
    const curve = new THREE.QuadraticBezierCurve3(root, bow, wrist);
    const at = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const palm = new THREE.Vector3();
    const across = new THREE.Vector3();
    const out = new THREE.Vector3();
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const g = new THREE.Vector3();

    return {
      mesh,
      pose(fold, up, wag, follow, scale) {
        const on = fold > 0.001;
        flatten.swap(on);
        mesh.visible = on;
        if (!on) return null;
        const k = THREE.MathUtils.smoothstep(fold, 0.2, 1);
        // The forearm leads and the elbow drops as it comes out, so the arm is always bent.
        const lead = THREE.MathUtils.smoothstep(fold, 0, 0.6);
        root.copy(pivot).multiply(scale);
        root.y += RAISED.lift * Math.max(up, 0) * k;
        const run = (i: 0 | 1, share: number, turn: number, from: THREE.Vector3) => {
          const angle = THREE.MathUtils.lerp(rest[i].angle, raised[i].angle, share) + turn;
          // Drawn in a little on the way, so the paw stays close as it swings out and up.
          const length =
            THREE.MathUtils.lerp(rest[i].length, raised[i].length, share) *
            (1 - 0.1 * Math.sin(Math.PI * share));
          return new THREE.Vector3(
            from.x - Math.cos(angle) * length,
            from.y + Math.sin(angle) * length,
            from.z + THREE.MathUtils.lerp(rest[i].z, raised[i].z, share),
          );
        };
        bow.copy(run(0, k, -SWAY * wag * k - DIP * Math.sin(Math.PI * fold), root));
        const reach = REACH * Math.sin(Math.PI * k);
        wrist.copy(run(1, lead, -SWING * follow * k - reach, bow));
        // It passes a little in front as it comes up, never flat out to the side.
        wrist.z += 0.25 * Math.sin(Math.PI * lead);
        curve.updateArcLengths();

        const points = curve.getPoints(PIECES);
        const pieces = points
          .slice(1)
          .map((end, i) =>
            roundCone(
              points[i]!.toArray(),
              end.toArray(),
              radius(i / PIECES, k),
              radius((i + 1) / PIECES, k),
            ),
          );
        const nearest =
          (runs: Field[]): Field =>
          (x, y, z) => {
            let d = Infinity;
            for (const piece of runs) d = Math.min(d, piece(x, y, z));
            return d;
          };
        // Only the upper arm melts into the body: the forearm passes the cheek without touching it.
        const arm = nearest(pieces.slice(0, PIECES / 2));
        flatten.swell(arm);

        for (let j = 0; j <= rings; j += 1) {
          const along = j - RINGS.cap;
          const paw = along > RINGS.arm;
          const t = Math.min(Math.max(along / RINGS.arm, 0), 1);
          // Past either end, how far round it: a quarter turn closing the root inside the body
          // (negative), and another rounding off the trotter.
          const turn =
            (paw ? (along - RINGS.arm) / RINGS.paw : Math.min(along / RINGS.cap, 0)) *
            (Math.PI / 2);
          curve.getPoint(t, at);
          curve.getTangent(t, tangent);
          palm.copy(PALM_REST).lerp(g.set(0, 0, 1), k);
          palm.addScaledVector(tangent, -palm.dot(tangent)).normalize();
          across.crossVectors(tangent, palm);
          // The trotter swells a little past the wrist and rounds off.
          const past = Math.sin(turn) * (paw ? PAW.length : shape.rootR * 0.7);
          const wristR = radius(1, k);
          const swell = wristR + (PAW.radius - wristR) * smooth(0, 0.16, past);
          const r = (paw ? swell : radius(t, k)) * Math.max(Math.cos(turn), 0) ** 0.75;
          for (let i = 0; i <= RINGS.round; i += 1) {
            const a = (i / RINGS.round) * Math.PI * 2;
            out.copy(palm).multiplyScalar(Math.cos(a)).addScaledVector(across, Math.sin(a));
            const side = out.dot(across) * r;
            // The two toes part in a shallow notch across the end.
            const notch = paw
              ? 0.07 * Math.exp(-((side / 0.05) ** 2)) * smooth(0.1, 0.34, past)
              : 0;
            p.copy(at)
              .addScaledVector(tangent, past - notch)
              .addScaledVector(out, r);
            n.copy(out)
              .multiplyScalar(Math.cos(turn))
              .addScaledVector(tangent, Math.sin(turn))
              .normalize();
            // The root runs out onto the same fillet the skin swells into.
            const width = melt(p.y) * smooth(0.6, 0.35, t);
            const gap = body(p.x, p.y, p.z);
            if (width > 0.01 && gap < width && gap > -0.5 * width) {
              const joined: Field = (x, y, z) => smin(body(x, y, z), arm(x, y, z), width);
              const under = smooth(width * 0.3, width * 0.8, arm(p.x, p.y, p.z));
              settle(joined, p, -0.003 - 0.012 * under, 6);
              n.lerp(
                slope(joined, p.x, p.y, p.z, g).normalize(),
                smooth(width, 0, gap),
              ).normalize();
            }
            const v = j * columns + i;
            position.setXYZ(v, p.x, p.y, p.z);
            normal.setXYZ(v, n.x, n.y, n.z);
            hoof.setXYZ(
              v,
              paw ? smooth(0.04, 0.14, past) : 0,
              side,
              smooth(0.1, 0.5, Math.max(n.dot(palm), n.z)),
            );
          }
        }
        position.needsUpdate = true;
        normal.needsUpdate = true;
        hoof.needsUpdate = true;
        return (p, n) => {
          const width = Math.max(melt(p.y), 0.02);
          if (arm(p.x, p.y, p.z) >= width) return;
          const joined: Field = (x, y, z) => smin(body(x, y, z), arm(x, y, z), width);
          // Enough steps to climb out from the thickest part of the root.
          settle(joined, p, 0, 16);
          slope(joined, p.x, p.y, p.z, n).normalize();
        };
      },
    };
  };
}
