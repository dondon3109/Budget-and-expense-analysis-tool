import * as THREE from "three";

import { grinMesh } from "../liveWave";
import type { PigModel } from "./pigShape";
import type { Palette } from "./pigMaterial";

// The face's details, set into the head along its surface: the eyes and the mouth.

/** Orients `object` so its +z faces along `normal`. */
function facing(object: THREE.Object3D, normal: readonly [number, number, number]) {
  object.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(...normal).normalize(),
  );
}

/**
 * An eye: a glossy dark-brown bead with a lighter brown rim, set into the face along its surface
 * normal, with one bright highlight to the upper right and a faint one low on the left, sized with
 * the head. The bead scales on y to
 * blink. Shut tight with joy it gives way to an arch of the `lid` color, so a happy squint reads as
 * ^ ^ rather than as a sleepy, flattened bead.
 */
export function eye(
  side: number,
  model: PigModel,
  head: THREE.Object3D,
  headAt: THREE.Vector3,
  o: Palette,
) {
  const { face } = model;
  const size = face.scale * o.eyeSize;
  const lid = o.lid;
  const { point, normal } = model.onSurface(side * face.eye.x, face.eye.y);
  const group = new THREE.Group();
  group.position.set(point[0], point[1], point[2]).sub(headAt);
  group.position.addScaledVector(new THREE.Vector3(...normal), -0.03 * face.scale);
  facing(group, normal);
  const glossy = (color: string) =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.25,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
  const iris = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), glossy(o.iris));
  iris.scale.set(0.2, 0.21, 0.075);
  // The pupil leaves a ring of warm brown iris round it, like the plush toy's glass eye.
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), glossy("#140907"));
  pupil.scale.set(0.145, 0.153, 0.073);
  pupil.position.z = 0.008;
  // One bright catchlight to the upper right and a faint small one opposite, low on the left.
  const white = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const spark = new THREE.Group();
  for (const [x, y, r, opacity] of [
    [0.06, 0.068, 0.054, 1],
    [-0.07, -0.07, 0.024, 0.7],
  ] as const) {
    const glint = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 10),
      opacity < 1
        ? new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity })
        : white,
    );
    glint.scale.set(r * 0.93, r, 0.02);
    glint.position.set(x, y, 0.075);
    spark.add(glint);
  }
  const bead = new THREE.Group();
  bead.scale.setScalar(size);
  bead.add(iris, pupil, spark);
  // A grown panda's eye shows a rim of white round the iris, so it reads against its black patch.
  if (face.sclera) {
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), glossy("#EDE7E0"));
    sclera.scale.set(0.235, 0.243, 0.06);
    sclera.position.z = -0.012;
    bead.add(sclera);
  }
  // The arch hugs the front of the bead, highest in the middle.
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i += 1) {
    const x = -0.19 + (0.38 * i) / 8;
    const u = x / 0.19;
    const z = 0.075 * Math.sqrt(Math.max(0, 1 - (x / 0.21) ** 2)) + 0.012;
    points.push(new THREE.Vector3(x, 0.06 * (1 - u * u) - 0.02, z));
  }
  const arch = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, 0.034, 8, false),
    new THREE.MeshStandardMaterial({ color: lid, roughness: 0.5 }),
  );
  arch.scale.setScalar(size);
  arch.visible = false;
  group.add(bead, arch);
  head.add(group);
  return { bead, spark, arch, size };
}

/**
 * Where the middle of the closed smile sits: on the happy grin's top edge (liveWave.ts's
 * `grinMesh`), so the line down from the nose meets both and never crosses into the grin.
 */
export function smileMiddle(smile: PigModel["face"]["smile"], scale: number) {
  return smile.y + 0.006 * scale - 0.2 * smile.halfWidth;
}

/**
 * A closed smile's corners rise `SMILE_RISE` of its half width above its middle along `|u|^SMILE_POWER`.
 * A parabola deep enough to dip 12% of the width turns its corners up past 25 degrees; the lower
 * power puts more of the bend near the middle so the corners read about 20 degrees in the render.
 */
const SMILE_RISE = 0.27;
const SMILE_POWER = 1.7;

/** The mouth: a thin U smile that gives way to an open, happy mouth (with a tongue) on a tap. */
export function mouth(model: PigModel, head: THREE.Object3D, headAt: THREE.Vector3, line: string) {
  const { scale } = model.face;
  const { y, halfWidth, lineHalfWidth } = model.face.smile;
  const points: THREE.Vector3[] = [];
  // A wide line (`lineHalfWidth`) curves up from its middle on the grin's top edge to corners
  // turned up (`SMILE_RISE`); a narrow one dips in a U below `y`.
  const wide = lineHalfWidth ?? 0;
  const half = wide || halfWidth;
  for (let i = 0; i <= 12; i += 1) {
    const x = -half + (2 * half * i) / 12;
    const u = x / half;
    const { point, normal } = model.onSurface(
      x,
      wide
        ? smileMiddle(model.face.smile, scale) + SMILE_RISE * half * Math.abs(u) ** SMILE_POWER
        : y - 0.034 * scale * (1 - u * u),
    );
    points.push(
      new THREE.Vector3(...point).addScaledVector(new THREE.Vector3(...normal), 0.004).sub(headAt),
    );
  }
  const smile = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, 0.012 * scale, 8, false),
    new THREE.MeshStandardMaterial({ color: line, roughness: 0.7 }),
  );
  head.add(smile);

  const { point, normal } = model.onSurface(0, y - 0.03 * scale);
  const open = new THREE.Group();
  open.position.set(point[0], point[1], point[2]).sub(headAt);
  facing(open, normal);
  const throat = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16),
    new THREE.MeshStandardMaterial({ color: "#5a1f2b", roughness: 0.7 }),
  );
  throat.scale.set(0.15, 0.075, 0.04);
  const tongue = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 12),
    new THREE.MeshStandardMaterial({ color: "#f07c90", roughness: 0.6 }),
  );
  tongue.scale.set(0.1, 0.035, 0.03);
  tongue.position.set(0, -0.03, 0.02);
  const inside = new THREE.Group();
  inside.scale.setScalar(scale);
  inside.add(throat, tongue);
  open.add(inside);
  open.scale.setScalar(0.001);
  head.add(open);
  const grin = grinMesh(
    (x, y) => model.onSurface(x, y),
    model.face.smile,
    scale,
    headAt,
    "#5a1f2b",
  );
  head.add(grin);
  return { smile, open, grin };
}
