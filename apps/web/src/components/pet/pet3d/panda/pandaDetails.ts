import * as THREE from "three";

import type { PandaModel } from "./pandaShape";

// A grown panda's small details, as rigid meshes riding their bones like the Legend's outfit
// (pandaOutfit.ts): ivory claws on its fingertips and feet, and two little front teeth under the
// smile. They are small and crisp, which the clay mesh's grid could not draw.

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
 * Two little rounded front teeth hanging from the middle of the smile, like a toy bear's. `open`
 * carries them up to the top of the happy open mouth (pigScene.ts's `mouth`) and out in front of
 * its dark inside, so they show at rest as a hint and fully when the mouth opens.
 */
function teeth(model: PandaModel, head: THREE.Object3D, headAt: THREE.Vector3) {
  const { scale, smile } = model.face;
  const { point, normal } = model.onSurface(0, smile.y - 0.034 * scale);
  const mount = new THREE.Group();
  mount.position.set(...point).sub(headAt);
  mount.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(...normal).normalize(),
  );
  const pair = new THREE.Group();
  const material = new THREE.MeshPhysicalMaterial({
    color: "#FFFCF5",
    roughness: 0.3,
    clearcoat: 0.8,
    clearcoatRoughness: 0.15,
  });
  const geometry = new THREE.SphereGeometry(1, 20, 14);
  for (const side of [-1, 1]) {
    const tooth = new THREE.Mesh(geometry, material);
    tooth.scale.set(0.027 * scale, 0.034 * scale, 0.013 * scale);
    tooth.position.set(side * 0.028 * scale, -0.028 * scale, 0);
    pair.add(tooth);
  }
  mount.add(pair);
  head.add(mount);
  return (openness: number) => {
    pair.position.set(0, 0.1 * scale * openness, (0.004 + 0.03 * openness) * scale);
  };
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

/**
 * Adds a grown panda's claws, nose, and teeth to its rig. Returns how to move the teeth with the mouth's
 * openness (0 shut to 1 open).
 */
export function dressDetails(
  model: PandaModel,
  rig: { head: THREE.Object3D; bones: readonly THREE.Object3D[] },
) {
  claws(model, rig.bones);
  nose(model, rig.bones[5]!);
  if (!model.teeth) return () => {};
  const move = teeth(model, rig.head, new THREE.Vector3(...model.bones[2]!.at));
  move(0);
  return move;
}
