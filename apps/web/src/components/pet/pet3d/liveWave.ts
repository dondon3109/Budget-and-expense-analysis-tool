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
  /** How far the hand hangs below the upper arm's line while the elbow is below the shoulder. */
  trail: number;
  /**
   * How far the raised palm turns from the viewer toward the arm's outer side (0: to the viewer,
   * 1: straight out), rolling a hoof so its split faces out rather than showing from the side.
   */
  palmOut?: number;
}

const DEG = Math.PI / 180;

/**
 * The lift (`up`) over which the forearm folds from hanging to raised. Below `from` it hangs as
 * at rest while the elbow leads; at `to` and above it is wholly the raised pose, so the wave
 * itself never changes.
 */
const FOLD = { from: 0.72, to: 0.87, bend: 45 * (Math.PI / 180) };
/** The way the folding forearm passes: toward the viewer, so it never lies straight along the upper arm. */
const FOLD_THROUGH = new THREE.Vector3(0, 0, 1);

/**
 * A waving arm's rig for a lively wave: each frame it turns the upper arm and the forearm
 * straight to where the path puts them, rather than blending a raised pose in. The arm rises
 * forward and out with the elbow leading and the hand trailing below it until the elbow passes
 * the shoulder; then the forearm folds up and swings side to side from the elbow, a beat behind
 * the upper arm's smaller sway, and the palm (or the hoof's front) turns to the viewer. It comes
 * down the same way. Directions are in the arm's parent frame, which the arm's rest turn is not.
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
  const foreAt = angle(forearm);
  const foreLean = lean(forearm);
  const restBend = foreAt - upperAt;

  const u = new THREE.Vector3();
  const f = new THREE.Vector3();
  const p = new THREE.Vector3();
  const carry = new THREE.Quaternion();
  const basis = new THREE.Matrix4();
  const restBasis = new THREE.Matrix4();
  const third = new THREE.Vector3();
  const hinge = new THREE.Vector3();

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
   * rest, about 1 raised) and the swing's phase for the upper arm and the forearm (-1 at the
   * inner end, 1 at the outer).
   */
  return (
    up: number,
    swing: number,
    follow: number,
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
    // The hand trails below the elbow until the elbow passes the shoulder, then folds up.
    const fold = smoothstep(raise, FOLD.from, FOLD.to);
    // Below the raised pose it folds toward the raised bend whatever the upper arm's angle, so the
    // fold below never passes through the straight arm.
    const folded = 1 - (1 - smoothstep(a, -0.15, 0.35)) * fold;
    const low = restBend + (-pose.trail * DEG - restBend) * smoothstep(raise, 0, 0.35);
    const middle = ((pose.bendIn + pose.bendOut) / 2) * DEG;
    const half = ((pose.bendIn - pose.bendOut) / 2) * DEG;
    const bend = low + (middle - half * follow - low) * folded;
    toward(a + bend, foreLean + (pose.foreAhead - foreLean) * ahead, f);
    // Low, the forearm hangs as at rest while the elbow leads it up (or down), then folds up
    // through pointing at the viewer: folding in the picture's plane, it would pass straight out
    // along the upper arm, a stiff T at shoulder height.
    if (fold < 1) {
      const o = 1 - fold;
      f.multiplyScalar(fold * fold)
        .addScaledVector(forearm, o * o)
        .addScaledVector(FOLD_THROUGH, 2 * fold * o)
        .normalize();
      // Nor does it straighten past `FOLD.bend` once the arm is well off its rest, wherever the
      // two paths meet; the limit eases off toward the rest and as the raised pose takes over.
      const least = FOLD.bend * Math.min(1, 4 * o) * smoothstep(raise, 0.1, 0.35);
      const bent = u.angleTo(f);
      if (bent < least) {
        hinge.crossVectors(u, f);
        if (hinge.lengthSq() < 1e-8) hinge.crossVectors(u, FOLD_THROUGH);
        f.applyAxisAngle(hinge.normalize(), least - bent);
      }
    }
    arm.setFromUnitVectors(upper, u);
    // The palm turns from where the turn carries it at rest toward the viewer (or partly out, by
    // palmOut) as the arm folds up.
    p.copy(rest).applyQuaternion(carry.setFromUnitVectors(forearm, f));
    p.lerp(palmFacing, folded * fold);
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
