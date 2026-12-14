import * as THREE from "three";

import { grinMesh } from "../liveWave";
import { smileMiddle } from "./pandaFace";
import type { PigModel } from "./pigShape";

// The grown panda's face, after the reference toy's: round eyes with whites, flush in the face, a
// broad smile with turned up corners, and a wide open D of a grin with its tongue. Its younger
// stages keep their own (pandaFace.ts).

/** The eye's half width, half height, and depth, and the iris's and pupil's radii. */
const EYE = { rx: 0.106, ry: 0.11, rz: 0.04, iris: 0.076, pupil: 0.046 };
/** How much higher the closed smile's corners are than its middle, as a share of its half width. */
const RISE = 0.34;

/**
 * An eye: a shallow white dome lying flush on the face, with a brown iris and black pupil looking
 * at the viewer and two highlights. The whole bead scales on y to blink; shut with joy it gives
 * way to a thick arch set a little low.
 */
export function grownEye(
  side: number,
  model: PigModel,
  head: THREE.Object3D,
  headAt: THREE.Vector3,
) {
  const { point, normal } = model.onSurface(side * model.face.eye.x, model.face.eye.y);
  const group = new THREE.Group();
  group.position.set(point[0], point[1], point[2]).sub(headAt);
  // Turned only part of the way out along the face, so both eyes look at the viewer.
  group.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(normal[0] * 0.6, normal[1] * 0.4, normal[2]).normalize(),
  );
  const ball = (color: string, roughness: number) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: 0.8, clearcoatRoughness: 0.12 });
  const disc = (
    material: THREE.Material,
    scale: [number, number, number],
    at: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), material);
    mesh.scale.set(...scale);
    mesh.position.set(...at);
    return mesh;
  };
  const front = EYE.rz * 0.62;
  const sclera = disc(ball("#EDE6DE", 0.35), [EYE.rx, EYE.ry, EYE.rz], [0, 0, 0]);
  const iris = disc(ball("#6A3A1C", 0.25), [EYE.iris, EYE.iris, 0.022], [0, -0.004, front]);
  const pupil = disc(
    ball("#120806", 0.2),
    [EYE.pupil, EYE.pupil, 0.015],
    [0, -0.004, front + 0.012],
  );
  const spark = new THREE.Group();
  const white = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  spark.add(
    disc(white, [0.022, 0.022, 0.008], [0.026, 0.024, front + 0.028]),
    disc(white, [0.009, 0.009, 0.004], [-0.028, -0.03, front + 0.027]),
  );
  const bead = new THREE.Group();
  bead.add(sclera, iris, pupil, spark);
  const arc = Array.from({ length: 9 }, (_, i) => {
    const u = i / 4 - 1;
    return new THREE.Vector3(u * 0.125, 0.055 * (1 - u * u) - 0.045, -0.018 * u * u);
  });
  // A flat painted arc on the patch, not a raised tube: the tube is pressed nearly flat.
  const arch = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc), 32, 0.022, 8, false),
    new THREE.MeshStandardMaterial({ color: "#D6CEC4", roughness: 0.9 }),
  );
  arch.geometry.scale(1, 1, 0.25);
  arch.position.z = 0.062;
  arch.visible = false;
  group.add(bead, arch);
  head.add(group);
  return { bead, spark, arch, size: 1 };
}

/** The closed smile, the open grin that takes its place on a wave, and tongue. */
export function grownMouth(
  model: PigModel,
  head: THREE.Object3D,
  headAt: THREE.Vector3,
  line: string,
) {
  const { face } = model;
  const half = face.smile.lineHalfWidth!;
  const middle = smileMiddle(face.smile, face.scale);
  const onSurface = (x: number, y: number) => model.onSurface(x, y);
  const sink = face.smile.sink ?? 0;
  const material = new THREE.MeshStandardMaterial({ color: line, roughness: 0.7 });
  /** A line `radius` thick over the muzzle, `width` half as wide, at the height `at` gives. */
  const stroke = (width: number, radius: number, at: (u: number) => number) => {
    const points = Array.from({ length: 17 }, (_, i) => {
      const u = i / 8 - 1;
      const { point, normal } = onSurface(u * width, at(u));
      return new THREE.Vector3(...point)
        .addScaledVector(new THREE.Vector3(...normal), 0.002 - sink)
        .sub(headAt);
    });
    const curve = new THREE.CatmullRomCurve3(points);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, 64, radius, 8, false), material);
  };
  const smile = new THREE.Group();
  smile.add(
    stroke(half, face.smile.radius ?? 0.0128, (u) => middle + RISE * half * Math.abs(u) ** 2.2),
  );
  const grin = grinMesh(onSurface, face.smile, face.scale, headAt, "#4E1822", 0.022 - sink);
  // The tongue: a soft mound in the bottom of the grin, inside its lips.
  const tongue = grinMesh(onSurface, face.smile, face.scale, headAt, "#E86A80", 0.027 - sink, {
    half: 0.62,
    from: (u) => 1 - 0.42 * Math.sqrt(Math.max(1 - u * u, 0)),
  });
  // It opens and closes with the grin that carries it.
  tongue.visible = true;
  tongue.morphTargetInfluences = grin.morphTargetInfluences!;
  grin.add(tongue);
  head.add(smile, grin);
  // It has no teeth to grow with the clay's round mouth, so that stays empty.
  const open = new THREE.Group();
  head.add(open);
  return { smile, open, grin };
}
