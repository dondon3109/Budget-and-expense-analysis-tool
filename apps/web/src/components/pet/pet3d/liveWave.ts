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
  /**
   * Lift elbow first, for an arm that hangs out from a sloping shoulder: the forearm folds up
   * up the front of the body with the upper arm near its rest, and the upper arm then lifts
   * with the elbow still bent, so the arm never swings out nearly straight (see `ELBOW`).
   */
  elbowLed?: boolean;
  /**
   * For a thick arm whose elbow stays low and close: the forearm comes forward and up on its way
   * to the wave (`TUCK`), so the paw rises in an arc and never passes through a level bar.
   */
  tucked?: boolean;
}

const DEG = Math.PI / 180;

/**
 * When the forearm folds up into the wave and back down: seconds from the wave's start (`up`) and
 * before its end (`down`). It runs on the clock rather than on the lift, whose spring crosses the
 * middle of its rise in a few frames: tied to the lift, the hand would jump. The fold runs in two
 * overlapping legs, each easing in and out on its own share of the fold: first the forearm folds
 * up out to the side while the elbow stays low (`low`), then the upper arm lifts it, already
 * standing, beside the head (from `lift` on). Coming down, the fold runs backward.
 */
const FOLD = {
  up: { from: 0, to: 0.4 },
  down: { from: 0.5, to: 0.1 },
  low: 0.65,
  lift: 0.4,
} as const;
/**
 * The forearm's two stops on its way up, as shares out to the side, up, and toward the viewer:
 * out from the elbow and a little up and back, then standing over it, leaning out.
 */
const OUT = { out: 0.85, up: 0.35, ahead: -0.3 };
const STANDING = { out: 0.9, up: 1, ahead: 0 };

/**
 * The elbow-led lift (`elbowLed`), as shares of the fold: the forearm folds up by `fold`, the
 * upper arm lifts from `lift` to `settle`, and the forearm opens out into the wave over the rest.
 * While the forearm folds, the elbow eases `spread` degrees out off the flank. The forearm's
 * stops, as shares out to the side, up, and toward the viewer: forward and down in front of the
 * belly, then forward and up toward the chest (`path`), so it folds up the front of the body
 * rather than out sideways along a sloping upper arm or back past the hip, where it reads as a
 * wing; standing over the low elbow (`standing`); and about upright over the raised one
 * (`upright`), so the elbow stays bent until the arm is up. The fold runs as fast as the hand's
 * top speed allows, so the forearm still points down in front for its first frames.
 */
const ELBOW = {
  fold: 0.6,
  lift: 0.5,
  settle: 0.9,
  spread: 20,
  path: [
    { out: 0.4, up: -1.1, ahead: 0.85 },
    { out: -0.3, up: 0.5, ahead: 0.85 },
  ],
  standing: { out: 0.3, up: 1, ahead: 0.2 },
  upright: { out: 0.1, up: 1, ahead: 0 },
} as const;

/** A tucked wave's way up for the forearm: out to the side, up, and well toward the viewer. */
const TUCK = { out: 0.65, up: 0.62, ahead: 0.5 };
/** Where, in the fold, a tucked wave's upper arm starts to lift. */
const TUCK_LIFT = 0.15;

/**
 * How far a waving forearm has folded up (0: hanging as at rest, 1: in the wave) `waving` seconds
 * into a wave `length` seconds long, at an even rate. A wave started again on the way down starts
 * from `from`, the fold it had reached, so the forearm never snaps back down.
 */
export function waveFold(waving: number, length: number, from = 0) {
  const { up, down } = FOLD;
  const share = (x: number, a: number, b: number) => THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  const rise = Math.max(share(waving, up.from, up.to), from);
  return Math.min(rise, 1 - share(waving, length - down.from, length - down.to));
}

/**
 * 0 to 1 as `x` runs from `a` to `b`, speeding up over the first sixth or so, steady through the
 * middle, and slowing over the last: its top speed is a fifth over the average, where a
 * smoothstep's is half over, so the hand covers its way soonest without passing a top speed.
 */
function cruise(x: number, a: number, b: number) {
  const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  const ramp = 0.18;
  const v = 1 / (1 - ramp);
  if (k < ramp) return (v / (2 * ramp)) * k * k;
  if (k > 1 - ramp) return 1 - (v / (2 * ramp)) * (1 - k) * (1 - k);
  return v * (k - ramp / 2);
}

/**
 * A waving arm's rig for a lively wave: each frame it turns the upper arm and the forearm
 * straight to where the path puts them, rather than blending a raised pose in. With the elbow
 * low the forearm first folds up out to the side (`waveFold`); then the upper arm rises
 * forward and out, carrying the standing forearm up beside the head, and the forearm swings side
 * to side from the elbow, a beat behind the upper arm's smaller sway, and the palm (or the hoof's
 * front) turns to the viewer. It comes down the reverse way: the upper arm lowers first, then the
 * forearm folds down out beside the chest and the hip. Directions are in the arm's parent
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
  // While the elbow stays low the forearm folds up out to the side, never across the body, where
  // a round belly swallows it and the paw would rise over the face; then it stands over the
  // elbow, leaning out, and only then does the upper arm lift it, the paw beside the head. Out a
  // little back keeps it from pointing at the viewer at 35 degrees, and up a little keeps it from
  // lying level, a stiff T.
  const through = new THREE.Vector3(side * OUT.out, OUT.up, OUT.ahead).normalize();
  const standing = new THREE.Vector3(side * STANDING.out, STANDING.up, STANDING.ahead).normalize();
  const level = hang.angleTo(through) / (hang.angleTo(through) + through.angleTo(standing));
  const stop = (v: { out: number; up: number; ahead: number }) =>
    new THREE.Vector3(side * v.out, v.up, v.ahead).normalize();
  // The elbow-led fold's stops from the hang, and how far along the fold each is reached (by the
  // angle turned, so the forearm turns at one rate).
  const elbowStops = [hang, ...ELBOW.path.map(stop), stop(ELBOW.standing)];
  const elbowUpright = stop(ELBOW.upright);
  const elbowTurns = elbowStops.slice(1).map((v, i) => elbowStops[i]!.angleTo(v));
  const elbowTotal = elbowTurns.reduce((sum, turn) => sum + turn, 0);
  const tucking = new THREE.Vector3(side * TUCK.out, TUCK.up, TUCK.ahead).normalize();
  const bezierA = new THREE.Vector3();
  const bezierB = new THREE.Vector3();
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
   * inner end, 1 at the outer), and how far the forearm has folded up (`waveFold`). Returns how
   * far the upper arm is lifted, which the shoulder's rise and the upper arm's reach follow.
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
    const led = pose.elbowLed === true;
    const low = led ? cruise(fold, 0, ELBOW.fold) : cruise(fold, 0, FOLD.low);
    // A tucked wave's fold and lift are already eased in time, so each is a smooth map of the fold
    // rather than a cruise with a speed of its own, which would start and stop the arm in steps.
    const tucked = pose.tucked === true && !led;
    const lifting = tucked
      ? THREE.MathUtils.smootherstep(fold, TUCK_LIFT, 1)
      : led
        ? cruise(fold, ELBOW.lift, ELBOW.settle)
        : cruise(fold, FOLD.lift, 1);
    const settling = led ? cruise(fold, ELBOW.settle, 1) : lifting;
    const raise = Math.max(up, 0) * lifting;
    // It turns toward the viewer early, so it rises forward and out, not straight out sideways.
    const ahead = smoothstep(raise, 0, 0.5);
    // Elbow first, the elbow eases out off the flank while the forearm folds, so the forearm
    // passes in front of the belly instead of through it.
    const spread = led ? ELBOW.spread * DEG * smoothstep(low, 0, 0.7) * (1 - raise) : 0;
    const a =
      upperAt +
      spread +
      (pose.rise * DEG - upperAt) * raise -
      pose.sway * DEG * swing * Math.min(raise, 1);
    toward(a, upperLean + (pose.ahead - upperLean) * ahead, u);
    const middle = ((pose.bendIn + pose.bendOut) / 2) * DEG;
    const half = ((pose.bendIn - pose.bendOut) / 2) * DEG;
    // The forearm heads for where it points once the arm is up, so it never swings out and back.
    const top = Math.max(up, 0);
    const topAt =
      upperAt + (pose.rise * DEG - upperAt) * top - pose.sway * DEG * swing * Math.min(top, 1);
    const topAhead = foreLean + (pose.foreAhead - foreLean) * smoothstep(top, 0, 0.5);
    toward(topAt + middle - half * follow, topAhead, f);
    // Folding, the forearm turns along its path (each leg at one rate, so the hand never jumps),
    // and lifting it turns on from there; coming down it retraces both, the upper arm first.
    if (led && settling < 1) {
      // Elbow first: the forearm folds up the front of the body, stands over the elbow while the
      // upper arm lifts it, and opens out into the wave only once the arm is up.
      const target = f.clone();
      let left = low * elbowTotal;
      let leg = 0;
      while (leg < elbowTurns.length - 1 && left > elbowTurns[leg]!) left -= elbowTurns[leg++]!;
      arc(elbowStops[leg]!, elbowStops[leg + 1]!, Math.min(left / elbowTurns[leg]!, 1), f);
      if (lifting > 0) arc(f.clone(), elbowUpright, lifting, f);
      if (settling > 0) arc(f.clone(), target, settling, f);
    } else if (pose.tucked) {
      // One curve from the hang to the wave, bowed toward the tuck (a quadratic Bezier on the
      // sphere), so the forearm never stops at the tuck on its way: its speed is continuous.
      const target = f.clone();
      const k = THREE.MathUtils.clamp(fold, 0, 1);
      arc(hang, tucking, k, bezierA);
      arc(tucking, target, k, bezierB);
      arc(bezierA, bezierB, k, f);
    } else if (!led && lifting < 1) {
      const target = f.clone();
      if (low < level) arc(hang, through, low / level, f);
      else arc(through, standing, (low - level) / (1 - level), f);
      if (lifting > 0) arc(f.clone(), target, lifting, f);
    }
    arm.setFromUnitVectors(upper, u);
    // The palm turns from where the turn carries it at rest toward the viewer (or partly out, by
    // palmOut) as the arm folds up.
    p.copy(rest).applyQuaternion(carry.setFromUnitVectors(forearm, f));
    p.lerp(palmFacing, fold);
    frame(f, p, basis).multiply(restInverse);
    fore.setFromRotationMatrix(basis).premultiply(carry.copy(arm).invert());
    return raise;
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
  // How far it stands off the surface, so a tongue can lie just in front of a mouth.
  lift = 0.006,
  // Only a part of the grin, for a tongue inside it: its half width as a share of the grin's,
  // and where each of its columns starts, as a share of the way down the grin (`u` -1 to 1).
  part?: { half: number; from: (u: number) => number },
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
        const along = -1 + (2 * i) / columns;
        const u = along * (part?.half ?? 1);
        const from = part?.from(along) ?? 0;
        const edge = top - dip * (1 - u * u);
        const deep = (height - dip) * Math.max(0, 1 - u * u) ** 0.55;
        const { point, normal } = onSurface(
          u * width * (0.6 + 0.4 * open),
          edge - (from + (j / rows) * (1 - from)) * deep * open,
        );
        positions.push(
          point[0] + normal[0] * lift - headAt.x,
          point[1] + normal[1] * lift - headAt.y,
          point[2] + normal[2] * lift - headAt.z,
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
