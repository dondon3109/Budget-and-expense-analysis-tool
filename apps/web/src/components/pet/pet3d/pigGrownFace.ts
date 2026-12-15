import * as THREE from "three";

import { grinMesh } from "./liveWave";
import type { PigModel } from "./panda/pigShape";
import { ribbon, type Stitch } from "./pigGrownCloth";
import { HEAD_SCALE } from "./pigGrownShape";
import { fabric } from "./pigGrownWear";

// The grown pig's face and hair: small confident eyes under heavy black brows, a slight smirk, a
// wide grin for the wave, and a black topknot.

/** Where the eyes and brows sit on the face (the right one). */
export const EYE = { x: 0.19, y: 3.622 };
/** The eye's half width, half height, and depth. */
const WHITE = { rx: 0.098, ry: 0.081, rz: 0.044 };
const DARK = "#1D1312";

type Model = Pick<PigModel, "face" | "onSurface">;

/** A stitched line over the face through `spots` (x, y), `radius` gives its thickness along it. */
function onFace(
  model: Model,
  headAt: THREE.Vector3,
  spots: [number, number][],
  radius: (s: number) => number,
  lift: number,
  color: string,
  roughness: number,
) {
  const curve = new THREE.CatmullRomCurve3(spots.map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const path = Array.from({ length: 25 }, (_, i): Stitch => {
    const s = i / 24;
    const { x, y } = curve.getPoint(s);
    const { point, normal } = model.onSurface(x, y);
    const n = new THREE.Vector3(...normal);
    return {
      at: new THREE.Vector3(...point).addScaledVector(n, lift).sub(headAt),
      normal: n,
      wide: radius(s),
      thick: radius(s) * 0.75,
    };
  });
  return new THREE.Mesh(ribbon(path), new THREE.MeshStandardMaterial({ color, roughness }));
}

/** An eye: a white almond with a dark brown iris, a heavy upper lid, and one highlight. */
function eye(side: number, model: Model, head: THREE.Object3D, headAt: THREE.Vector3) {
  const { point, normal } = model.onSurface(side * EYE.x, EYE.y);
  const group = new THREE.Group();
  group.position.set(point[0], point[1], point[2]).sub(headAt);
  // Turned only part of the way out along the face, so both eyes look at the viewer.
  group.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(normal[0] * 0.55, normal[1] * 0.4, normal[2]).normalize(),
  );
  const ball = (color: string, roughness: number) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: 0.9, clearcoatRoughness: 0.1 });
  const disc = (
    material: THREE.Material,
    scale: [number, number, number],
    at: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material);
    mesh.scale.set(...scale);
    mesh.position.set(...at);
    return mesh;
  };
  const front = WHITE.rz * 0.66;
  const spark = disc(
    new THREE.MeshBasicMaterial({ color: "#ffffff" }),
    [0.019, 0.019, 0.007],
    [0.022, 0.022, front + 0.028],
  );
  const lid = ribbon(
    Array.from({ length: 13 }, (_, i): Stitch => {
      const u = i / 6 - 1;
      return {
        at: new THREE.Vector3(
          u * WHITE.rx * 1.02,
          WHITE.ry * 0.86 * (1 - u * u * 0.8) + side * u * 0.006,
          front * (1 - u * u * 0.7) + 0.006,
        ),
        normal: new THREE.Vector3(0, 0, 1),
        wide: 0.014 * (1 - Math.abs(u) * 0.5),
        thick: 0.013,
      };
    }),
  );
  const bead = new THREE.Group();
  bead.add(
    disc(ball("#F1EAE2", 0.35), [WHITE.rx, WHITE.ry, WHITE.rz], [0, 0, 0]),
    disc(ball("#4A2614", 0.22), [0.066, 0.073, 0.026], [-side * 0.006, -0.002, front]),
    disc(ball("#0F0706", 0.2), [0.042, 0.046, 0.016], [-side * 0.006, -0.002, front + 0.012]),
    spark,
    new THREE.Mesh(lid, new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.6 })),
  );
  // Shut with joy, the eye is a happy arch.
  const arch = new THREE.Mesh(
    ribbon(
      Array.from({ length: 13 }, (_, i): Stitch => {
        const u = i / 6 - 1;
        return {
          at: new THREE.Vector3(u * 0.106, 0.064 * (1 - u * u) - 0.036, -0.022 * u * u),
          normal: new THREE.Vector3(0, 0, 1),
          wide: 0.02 * (1 - u * u * 0.4),
          thick: 0.012,
        };
      }),
    ),
    new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.6 }),
  );
  arch.position.z = 0.034;
  arch.visible = false;
  group.add(bead, arch);
  head.add(group);
  return { bead, spark, arch, size: 1 };
}

/** A heavy brow, thick at the nose and lifting to a finer outer end. */
function brow(side: number, model: Model, headAt: THREE.Vector3) {
  return onFace(
    model,
    headAt,
    [
      [side * 0.07, 3.765],
      [side * 0.185, 3.808],
      [side * 0.31, 3.765],
    ],
    (s) => 0.033 * Math.sin(Math.PI * (0.12 + 0.82 * s)) ** 0.5 * (1 - 0.35 * s),
    0.012,
    DARK,
    0.75,
  );
}

/** The black topknot bun on the crown, with a tie round its foot. */
function topknot(headAt: THREE.Vector3) {
  const hair = fabric("#1A1417", 0.38, "#6D6270");
  const knot = new THREE.Group();
  const bun = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), hair);
  bun.scale.set(0.21, 0.16, 0.2);
  bun.position.set(0, 0.075, 0);
  const tie = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.022, 12, 48), hair);
  tie.rotation.x = Math.PI / 2;
  tie.position.y = 0.012;
  knot.add(bun, tie);
  knot.position.set(0, 3.975, -0.06).sub(headAt);
  knot.rotation.x = -0.12;
  knot.traverse((o) => (o.castShadow = true));
  return knot;
}

/** The face on the grown pig's head, with what the scene animates: eyes, smirk, and grin. */
export function grownPigFace(model: Model, bone: THREE.Object3D, headAt: THREE.Vector3) {
  // Everything here is placed in head space, about the neck's pivot.
  const head = new THREE.Group();
  head.scale.setScalar(HEAD_SCALE);
  bone.add(head);
  const eyes = [eye(-1, model, head, headAt), eye(1, model, head, headAt)];
  head.add(brow(-1, model, headAt), brow(1, model, headAt), topknot(headAt));

  const { smile: at, scale } = model.face;
  // A slight smirk: level on the left, curling up on the right.
  const smile = onFace(
    model,
    headAt,
    [
      [-0.125, at.y - 0.004],
      [-0.04, at.y - 0.028],
      [0.06, at.y - 0.02],
      [0.14, at.y + 0.028],
    ],
    (s) => 0.015 * Math.sin(Math.PI * (0.1 + 0.8 * s)) ** 0.6,
    0.004,
    "#8A3B38",
    0.6,
  );
  const onSurface = (x: number, y: number) => model.onSurface(x, y);
  const grin = grinMesh(onSurface, at, scale, headAt, "#4E1822", 0.01);
  const tongue = grinMesh(onSurface, at, scale, headAt, "#E86A80", 0.015, {
    half: 0.62,
    from: (u) => 1 - 0.42 * Math.sqrt(Math.max(1 - u * u, 0)),
  });
  // It opens and closes with the grin that carries it.
  tongue.visible = true;
  tongue.morphTargetInfluences = grin.morphTargetInfluences!;
  grin.add(tongue);
  head.add(smile, grin);
  // The round mouth of the young pig's clay stays empty.
  const open = new THREE.Group();
  head.add(open);
  return { eyes, smile, open, grin };
}
