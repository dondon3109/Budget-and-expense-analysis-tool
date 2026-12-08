import * as THREE from "three";

/**
 * A lively wave's path for one stage, in degrees. Each direction is an angle in the front view
 * (from the horizontal out to the side, up positive) plus a share it leans toward the viewer.
 */
export interface LiveWavePose {
  /** The raised upper arm's angle above the horizontal, out to the side, in the front view. */
  rise: number;
  /** How far the raised upper arm and the forearm lean toward the viewer (shares of their reach). */
  ahead: number;
  foreAhead: number;
  /** The elbow's bend at the inner (head-side) and outer ends of each swing. */
  bendIn: number;
  bendOut: number;
  /** How much longer the upper arm reaches while raised (a share of its length). */
  reach: number;
  /**
   * How far the shoulder rises while the arm is raised, so a short arm's hand reaches the ears
   * without stretching the upper arm into a pole.
   */
  lift: number;
  /** How far the upper arm sways each way with the swing. */
  sway: number;
  /**
   * How far the raised palm turns from the viewer toward the arm's outer side (0: to the viewer,
   * 1: straight out), rolling a hoof so its split faces out rather than showing from the side.
   */
  palmOut?: number;
}

const DEG = Math.PI / 180;

/**
 * When the forearm folds up into the wave and back down: seconds from the wave's start (`up`) and
 * before its end (`down`). It runs on the clock rather than on the lift, whose spring crosses the
 * middle of its rise in a few frames: tied to the lift, the forearm would jump. The fold has a
 * long way to turn (down, across the front of the shoulder, and up), so it takes most of the
 * rise. `ease` above 1 holds it back while the lift's spring throws the elbow up fastest; below 1
 * the drop folds the forearm down early, before the elbow comes down past the shoulder.
 */
const FOLD = {
  up: { from: 0, to: 0.48, ease: 1.25 },
  down: { from: 0.58, to: 0.12, ease: 0.7 },
} as const;

/**
 * How far a waving forearm has folded up (0: hanging as at rest, 1: in the wave) `waving` seconds
 * into a wave `length` seconds long. A wave started again on the way down starts from `from`, the
 * fold it had reached, so the forearm never snaps back down.
 */
export function waveFold(waving: number, length: number, from = 0) {
  const { up, down } = FOLD;
  const rise = Math.max(cruise(waving, up.from, up.to) ** up.ease, from);
  return Math.min(rise, 1 - cruise(waving, length - down.from, length - down.to) ** down.ease);
}

/**
 * 0 to 1 as `x` runs from `a` to `b`, speeding up over the first quarter, steady through the
 * middle half, and slowing over the last quarter: its top speed is a third over the average,
 * where a smoothstep's is half over.
 */
function cruise(x: number, a: number, b: number) {
  const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  const v = 4 / 3;
  if (k < 0.25) return 2 * v * k * k;
  if (k > 0.75) return 1 - 2 * v * (1 - k) * (1 - k);
  return v * (k - 0.125);
}

/**
 * A waving arm's rig for a lively wave: each frame it turns the upper arm and the forearm
 * straight to where the path puts them, rather than blending a raised pose in. The arm rises
 * forward and out with the elbow leading and the forearm hanging below it; the forearm folds up
 * across the front of the shoulder (`waveFold`) and swings side to side from the elbow, a beat
 * behind the upper arm's smaller sway, and the palm (or the hoof's front) turns to the viewer. It
 * comes down the reverse way, the forearm folding down first. Directions are in the arm's parent
 * frame, which the arm's rest turn is not.
 */
export function liveWave(
  side: number,
  shoulder: THREE.Vector3,
  elbow: THREE.Vector3,
  wrist: THREE.Vector3,
  palm: THREE.Vector3,
  pose: LiveWavePose,
) {
  const upper = elbow.clone().sub(shoulder).normalize();
  const forearm = wrist.clone().sub(elbow).normalize();
  const rest = palm.clone().normalize();
  const palmOut = pose.palmOut ?? 0;
  const palmFacing = new THREE.Vector3(side * palmOut, 0, 1 - palmOut).normalize();
  // A direction as its front-view angle (from out to the side, up positive) and its lean toward
  // the viewer as a share of its front-view length.
  const angle = (v: THREE.Vector3) => Math.atan2(v.y, side * v.x);
  const lean = (v: THREE.Vector3) => v.z / Math.hypot(v.x, v.y);
  const toward = (a: number, ahead: number, out: THREE.Vector3) =>
    out.set(side * Math.cos(a), Math.sin(a), ahead).normalize();
  const upperAt = angle(upper);
  const upperLean = lean(upper);
  const foreLean = lean(forearm);

  const u = new THREE.Vector3();
  const f = new THREE.Vector3();
  const p = new THREE.Vector3();
  const carry = new THREE.Quaternion();
  const basis = new THREE.Matrix4();
  const restBasis = new THREE.Matrix4();
  const third = new THREE.Vector3();
  const hang = forearm.clone();
  // Halfway through its fold the forearm lies level across the front of the shoulder, pointing
  // in and a little toward the viewer. Passing there, it is never straight out at shoulder height
  // (a stiff T), at the viewer (a stump seen from 35 degrees), or level forward (a handshake seen
  // from the side).
  const through = new THREE.Vector3(-side * 0.94, 0, 0.34).normalize();
  // Then it stands up over the elbow, leaning toward the viewer, before it opens out, so the hand
  // comes up beside the face rather than across it.
  const rising = new THREE.Vector3(0, 0.82, 0.57).normalize();
  // The fold's first half turns the forearm level; its second half rises and opens it into the
  // wave's middle pose, its two turns sharing that half by size.
  const raised = toward(
    (pose.rise + (pose.bendIn + pose.bendOut) / 2) * DEG,
    pose.foreAhead,
    new THREE.Vector3(),
  );
  const turns = [hang.angleTo(through), through.angleTo(rising), rising.angleTo(raised)];
  const level = 0.5;
  const risen = level + (0.5 * turns[1]!) / (turns[1]! + turns[2]!);
  const turnBy = new THREE.Quaternion();
  const still = new THREE.Quaternion();
  /** The direction a share `k` of the way along the great circle from `from` to `to`. */
  const arc = (from: THREE.Vector3, to: THREE.Vector3, k: number, out: THREE.Vector3) => {
    turnBy.setFromUnitVectors(from, to).slerp(still, 1 - k);
    return out.copy(from).applyQuaternion(turnBy);
  };

  /** A frame whose x is `along` and whose y is `facing` made square to it. */
  const frame = (along: THREE.Vector3, facing: THREE.Vector3, out: THREE.Matrix4) => {
    const y = facing.clone().addScaledVector(along, -facing.dot(along)).normalize();
    third.crossVectors(along, y);
    return out.makeBasis(along, y, third);
  };
  frame(forearm, rest, restBasis);
  const restInverse = restBasis.clone().invert();

  /**
   * Sets the arm's and the forearm's turns (each relative to its rest) for a lift `up` (0 at
   * rest, about 1 raised), the swing's phase for the upper arm and the forearm (-1 at the
   * inner end, 1 at the outer), and how far the forearm has folded up (`waveFold`).
   */
  return (
    up: number,
    swing: number,
    follow: number,
    fold: number,
    arm: THREE.Quaternion,
    fore: THREE.Quaternion,
  ) => {
    const { smoothstep } = THREE.MathUtils;
    const raise = Math.max(up, 0);
    // It turns toward the viewer early, so it rises forward and out, not straight out sideways.
    const ahead = smoothstep(raise, 0, 0.5);
    const a =
      upperAt + (pose.rise * DEG - upperAt) * raise - pose.sway * DEG * swing * Math.min(raise, 1);
    toward(a, upperLean + (pose.ahead - upperLean) * ahead, u);
    const middle = ((pose.bendIn + pose.bendOut) / 2) * DEG;
    const half = ((pose.bendIn - pose.bendOut) / 2) * DEG;
    toward(a + middle - half * follow, foreLean + (pose.foreAhead - foreLean) * ahead, f);
    // Until it has folded, the forearm hangs as at rest while the elbow leads it up, then swings
    // up across the front of the shoulder into the wave; coming down it folds down first the same
    // way. Each leg turns at an even rate, so the hand never jumps.
    if (fold < 1) {
      if (fold < level) arc(hang, through, fold / level, f);
      else if (fold < risen) arc(through, rising, (fold - level) / (risen - level), f);
      else arc(rising, f.clone(), (fold - risen) / (1 - risen), f);
    }
    arm.setFromUnitVectors(upper, u);
    // The palm turns from where the turn carries it at rest toward the viewer (or partly out, by
    // palmOut) as the arm folds up.
    p.copy(rest).applyQuaternion(carry.setFromUnitVectors(forearm, f));
    p.lerp(palmFacing, fold);
    frame(f, p, basis).multiply(restInverse);
    fore.setFromRotationMatrix(basis).premultiply(carry.copy(arm).invert());
  };
}

/**
 * A wide open grin for a lively wave, laid on the face along its surface: a D about 1.6 times as
 * wide as it is tall, its top edge a shallow smile with the corners up and its bottom a deep
 * curve, so it reads as a happy open mouth rather than a small round "o". Its one morph target
 * closes it to a narrow slit along the smile line, every point still on the face, so it opens and
 * closes without sinking into the chin.
 */
export function grinMesh(
  onSurface: (
    x: number,
    y: number,
  ) => { point: readonly [number, number, number]; normal: readonly [number, number, number] },
  smile: { y: number; halfWidth: number },
  scale: number,
  headAt: THREE.Vector3,
  color: string,
) {
  const width = smile.halfWidth * 1.6;
  const height = (2 * width) / 1.6;
  const dip = 0.1 * height;
  const top = smile.y + 0.006 * scale;
  const columns = 16;
  const rows = 6;
  const sheet = (open: number) => {
    const positions: number[] = [];
    for (let j = 0; j <= rows; j += 1) {
      for (let i = 0; i <= columns; i += 1) {
        const u = -1 + (2 * i) / columns;
        const edge = top - dip * (1 - u * u);
        const deep = (height - dip) * Math.max(0, 1 - u * u) ** 0.55;
        const { point, normal } = onSurface(
          u * width * (0.6 + 0.4 * open),
          edge - (j / rows) * deep * open,
        );
        positions.push(
          point[0] + normal[0] * 0.006 - headAt.x,
          point[1] + normal[1] * 0.006 - headAt.y,
          point[2] + normal[2] * 0.006 - headAt.z,
        );
      }
    }
    return new THREE.Float32BufferAttribute(positions, 3);
  };
  const indices: number[] = [];
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const a = j * (columns + 1) + i;
      const b = a + columns + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", sheet(1));
  geometry.morphAttributes.position = [sheet(0.05)];
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const grin = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide }),
  );
  grin.morphTargetInfluences = [1];
  grin.visible = false;
  return grin;
}
