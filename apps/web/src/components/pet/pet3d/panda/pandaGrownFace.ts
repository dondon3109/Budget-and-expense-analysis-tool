import * as THREE from "three";

import { grinMesh } from "../liveWave";
import { smileMiddle } from "./pandaFace";
import type { PigModel } from "./pigShape";
import type { Palette } from "./pigMaterial";

// The grown panda's face, after the reference toy's: eyes with whites under a soft upper lid, a
// broad smile with turned up corners, and a wide open D of a grin with its tongue. Its younger
// stages keep their own (pandaFace.ts).

/** The eye's half width, half height, and depth, and the iris's and pupil's radii. */
const EYE = { rx: 0.102, ry: 0.11, rz: 0.052, iris: 0.066, pupil: 0.041 };
/** How far down from the top the upper lid reaches (radians of the eye's round). */
const LID = 0.6;
/** How much higher the closed smile's corners are than its middle, as a share of its half width. */
const RISE = 0.34;

/**
 * An eye: a white ball with a brown iris and black pupil looking straight out, two highlights, and
 * a lid of the patch's fur over its top, so it looks warm rather than startled. The whole bead
 * scales on y to blink; shut with joy it gives way to a thick arch set a little low.
 */
export function grownEye(
  side: number,
  model: PigModel,
  head: THREE.Object3D,
  headAt: THREE.Vector3,
  o: Palette,
) {
  const { point, normal } = model.onSurface(side * model.face.eye.x, model.face.eye.y);
  const group = new THREE.Group();
  group.position.set(point[0], point[1], point[2]).sub(headAt);
  // Turned only part of the way out along the face, so both eyes look at the viewer.
  group.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(normal[0] * 0.5, normal[1] * 0.5, normal[2]).normalize(),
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
  const front = EYE.rz * 0.5;
  const sclera = disc(ball("#EDE6DE", 0.35), [EYE.rx, EYE.ry, EYE.rz], [0, 0, 0]);
  const look = -side * 0.008;
  const iris = disc(ball("#6A3A1C", 0.25), [EYE.iris, EYE.iris, 0.03], [look, -0.008, front]);
  const pupil = disc(
    ball("#120806", 0.2),
    [EYE.pupil, EYE.pupil, 0.02],
    [look, -0.008, front + 0.018],
  );
  const spark = new THREE.Group();
  const white = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  spark.add(
    disc(white, [0.019, 0.019, 0.008], [look + 0.024, 0.018, front + 0.038]),
    disc(white, [0.008, 0.008, 0.004], [look - 0.024, -0.03, front + 0.036]),
  );
  const lid = new THREE.Mesh(
    new THREE.SphereGeometry(1, 40, 12, 0, Math.PI * 2, 0, LID),
    new THREE.MeshStandardMaterial({ color: o.hoof, roughness: 0.8, side: THREE.DoubleSide }),
  );
  lid.scale.set(EYE.rx * 1.05, EYE.ry * 1.04, EYE.rz * 1.3);
  lid.rotation.x = 0.3;
  const bead = new THREE.Group();
  bead.add(sclera, iris, pupil, spark, lid);
  const arc = Array.from({ length: 9 }, (_, i) => {
    const u = i / 4 - 1;
    return new THREE.Vector3(u * 0.1, 0.055 * (1 - u * u) - 0.05, 0.075 - 0.025 * u * u);
  });
  const arch = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc), 32, 0.024, 8, false),
    new THREE.MeshStandardMaterial({ color: o.lid, roughness: 0.6 }),
  );
  arch.visible = false;
  group.add(bead, arch);
  head.add(group);
  return { bead, spark, arch, size: 1 };
}

/** The closed smile, the open grin that takes its place on a wave, and the grin's tongue. */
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
  const points = Array.from({ length: 17 }, (_, i) => {
    const u = i / 8 - 1;
    const { point, normal } = onSurface(u * half, middle + RISE * half * Math.abs(u) ** 2.2);
    return new THREE.Vector3(...point)
      .addScaledVector(new THREE.Vector3(...normal), 0.006)
      .sub(headAt);
  });
  const smile = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 64, 0.017, 8, false),
    new THREE.MeshStandardMaterial({ color: line, roughness: 0.7 }),
  );
  const grin = grinMesh(onSurface, face.smile, face.scale, headAt, "#4E1822", 0.022);
  // The tongue: a smaller D sharing the grin's bottom.
  const width = face.smile.halfWidth;
  const tongue = grinMesh(
    onSurface,
    { y: face.smile.y - width * 0.85, halfWidth: width * 0.48 },
    face.scale,
    headAt,
    "#E86A80",
    0.03,
  );
  // It opens with the grin that carries it, so it never closes by itself.
  tongue.visible = true;
  tongue.morphTargetInfluences![0] = 0;
  grin.add(tongue);
  head.add(smile, grin);
  // It has no teeth to grow with the clay's round mouth, so that stays empty.
  const open = new THREE.Group();
  head.add(open);
  return { smile, open, grin };
}
