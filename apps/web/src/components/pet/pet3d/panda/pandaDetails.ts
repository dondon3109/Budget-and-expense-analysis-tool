import * as THREE from "three";

import type { PandaModel } from "./pandaShape";

// A grown panda's small details, as rigid meshes riding their bones like the Legend's outfit
// (pandaOutfit.ts): ivory claws on its fingertips and feet, and two little front teeth in the
// open mouth. They are small and crisp, which the clay mesh's grid could not draw.

const IVORY = "#F1E8D6";

/**
 * Hangs each claw on its bone: a short rounded ivory nub, an oval a little flatter than wide, set
 * into its tip so about two thirds of it shows, so it reads as a claw without a point.
 */
function claws(model: PandaModel, bones: readonly THREE.Object3D[]) {
  const geometry = new THREE.SphereGeometry(1, 20, 14);
  const material = new THREE.MeshPhysicalMaterial({
    color: IVORY,
    roughness: 0.35,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
  });
  const forward = new THREE.Vector3(0, 0, 1);
  for (const { bone, at, dir, size } of model.claws) {
    const claw = new THREE.Mesh(geometry, material);
    const toward = new THREE.Vector3(...dir);
    claw.scale.set(size * 0.48, size * 0.4, size);
    claw.quaternion.setFromUnitVectors(forward, toward);
    claw.position.set(...at).addScaledVector(toward, -size * 0.35);
    claw.position.sub(new THREE.Vector3(...model.bones[bone]!.at));
    claw.castShadow = true;
    bones[bone]!.add(claw);
  }
}

/**
 * Two little front incisors set in the top of the happy open mouth (pigScene.ts's `mouth`), like a
 * toy bear's: each a flat tile, square at the gum and rounded at the tip, hanging just in front of
 * the dark inside. They ride the open mouth, which shrinks to nothing when it shuts, so they never
 * show on the closed smile and grow in with the mouth on a tap.
 */
function teeth(model: PandaModel, open: THREE.Object3D) {
  const material = new THREE.MeshPhysicalMaterial({
    color: "#FFFCF5",
    roughness: 0.3,
    clearcoat: 0.8,
    clearcoatRoughness: 0.15,
  });
  // A rounded tile 1 wide, 1.2 tall, and 0.5 thick, its top at y = 0 so it hangs from the gum.
  const tile = new THREE.Shape();
  tile.moveTo(-0.5, 0);
  tile.lineTo(0.5, 0);
  tile.lineTo(0.5, -0.7);
  tile.quadraticCurveTo(0.5, -1.2, 0, -1.2);
  tile.quadraticCurveTo(-0.5, -1.2, -0.5, -0.7);
  tile.closePath();
  const geometry = new THREE.ExtrudeGeometry(tile, {
    depth: 0.3,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 4,
    curveSegments: 10,
  });
  geometry.translate(0, 0, -0.15);
  // In the open mouth's own units (its throat is 0.09 by 0.07 by 0.04): hung from just inside the
  // top edge, a hair apart, and just in front of the throat's surface there.
  const pair = new THREE.Group();
  pair.scale.setScalar(model.face.scale);
  for (const side of [-1, 1]) {
    const tooth = new THREE.Mesh(geometry, material);
    tooth.scale.set(0.034, 0.034, 0.034);
    tooth.position.set(side * 0.0185, 0.066, 0.03);
    tooth.rotation.z = side * -0.05;
    pair.add(tooth);
  }
  open.add(pair);
}

/**
 * The nose as a glossy black bead laid just over the clay's own, riding the snout bone (so it
 * squishes with the muzzle). The clay's velvet sheen turns a dark surface grey when seen from the
 * side; this one stays deep black from every side with one small clear highlight.
 */
function nose(model: PandaModel, snout: THREE.Object3D) {
  if (!model.nose) return;
  const { at, radii } = model.nose;
  const bead = new THREE.Mesh(
    new THREE.SphereGeometry(1, 40, 24),
    new THREE.MeshPhysicalMaterial({
      color: "#0B0909",
      roughness: 0.5,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
      envMapIntensity: 0.3,
    }),
  );
  bead.scale.set(radii[0] * 1.04, radii[1] * 1.06, radii[2] * 1.06);
  bead.position.set(...at).sub(new THREE.Vector3(...model.bones[5]!.at));
  snout.add(bead);
}

/** Adds a grown panda's claws, nose, and teeth to its rig (the teeth inside its open mouth). */
export function dressDetails(
  model: PandaModel,
  rig: { open: THREE.Object3D; bones: readonly THREE.Object3D[] },
) {
  claws(model, rig.bones);
  nose(model, rig.bones[5]!);
  if (model.teeth) teeth(model, rig.open);
}
