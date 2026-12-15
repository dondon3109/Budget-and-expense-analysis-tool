import * as THREE from "three";

import { STAFF_R } from "./pandaHand";
import type { Field, PandaModel } from "./pandaShape";

// The Legend panda's outfit, an original martial-arts master's: loose ochre trousers gathered at
// the ankles over linen wraps, a wide indigo waist sash knotted at the front with two hanging ends,
// linen wraps on the wrists, and a golden bamboo staff held upright in the right hand. The white
// belly above the sash stays bare. Each piece is a rigid mesh riding one bone (the trousers' legs
// the leg bones, the wrist wraps the forearms, the sash and the rest of the trousers the body, the
// staff the right forearm), so it moves with the part it sits on, hop and wave included. Cloth is
// fitted to the body's own distance fields, so it lies on the body however that is shaped.
//
// PROTOTYPE: built the same way as the Legend pig's outfit (pigOutfit.ts).

const GOLD = "#E9B53F";
const TROUSERS = "#B4733A";
const SASH = "#27666F";
const LINEN = "#E6D8B8";
const LEAF = "#6DB54A";

type Vec3 = readonly [number, number, number];

/** A matte material for the straw and the sash, with a soft cloth sheen. */
function cloth(color: string, sheen: string, roughness = 0.78) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    sheen: 0.35,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(sheen),
  });
}

/**
 * Soft brushed gold. It reflects the studio environment directly (`envMap`), since the scene's own
 * environment is turned down for the clay, which would leave a metal dull brown.
 */
function gold(environment: THREE.Texture | null) {
  return new THREE.MeshStandardMaterial({
    color: GOLD,
    metalness: 0.7,
    roughness: 0.46,
    envMap: environment,
    envMapIntensity: 1.1,
  });
}

/** The point where a ray from `from` along `dir` (starting inside the surface) leaves `field`. */
function exit(field: Field, from: Vec3, dir: Vec3): THREE.Vector3 {
  let near = 0;
  let far = 4;
  for (let i = 0; i < 40; i += 1) {
    const mid = (near + far) / 2;
    const d = field(from[0] + dir[0] * mid, from[1] + dir[1] * mid, from[2] + dir[2] * mid);
    if (d < 0) near = mid;
    else far = mid;
  }
  return new THREE.Vector3(
    from[0] + dir[0] * near,
    from[1] + dir[1] * near,
    from[2] + dir[2] * near,
  );
}

const { clamp, smoothstep } = THREE.MathUtils;

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** One ring of a cloth tube: its center, the plane it lies in, and how far off the surface it is. */
interface Ring {
  at: THREE.Vector3;
  u: THREE.Vector3;
  v: THREE.Vector3;
  off: number;
  /** A fold in the cloth: the ring's offset follows `sin(count * angle)` by this much. */
  fold?: number;
}

/**
 * A tube of cloth: each ring is where rays from its center leave `field`, pushed out `off`, closed
 * round the tube. The ends are rolled in a little (a hem) and the mesh is lit from both sides, so
 * a rim shows no hole.
 */
function tube(field: Field, rings: Ring[], material: THREE.Material, around = 72, folds = 7) {
  const positions: number[] = [];
  const indices: number[] = [];
  const dir = new THREE.Vector3();
  rings.forEach(({ at, u, v, off, fold = 0 }) => {
    for (let k = 0; k < around; k += 1) {
      const a = (2 * Math.PI * k) / around;
      dir.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      const edge = exit(field, [at.x, at.y, at.z], [dir.x, dir.y, dir.z]);
      edge.addScaledVector(dir, off + fold * Math.sin(folds * a));
      positions.push(edge.x, edge.y, edge.z);
    }
  });
  for (let i = 0; i + 1 < rings.length; i += 1)
    for (let k = 0; k < around; k += 1) {
      const a = i * around + k;
      const b = i * around + ((k + 1) % around);
      indices.push(a, a + around, b, b, a + around, b + around);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  return mesh;
}

/** The ring heights from `top` down to `bottom`, `count` of them, with the hems rolled in. */
function levels(top: number, bottom: number, count: number) {
  return Array.from({ length: count + 1 }, (_, i) => top + ((bottom - top) * i) / count);
}

/** A cloth material that shows from both sides. */
function twoSided(color: string, sheen: string) {
  const material = cloth(color, sheen);
  material.side = THREE.DoubleSide;
  return material;
}

/** Where the right leg's axis stands at height `y`, and how it leans (mirrored for the left). */
function legAxis(side: number, y: number, leg: Vec3, ankle: Vec3) {
  const t = clamp((leg[1] - y) / (leg[1] - ankle[1]), 0, 1);
  return new THREE.Vector3(
    side * (leg[0] + (ankle[0] - leg[0]) * t),
    y,
    leg[2] + (ankle[2] - leg[2]) * t,
  );
}

// The right leg's hip and ankle (pandaGrown.ts), which its trousers follow down.
const HIP: Vec3 = [0.5, 0.95, -0.06];
const ANKLE: Vec3 = [0.56, 0.34, 0];
/** Where the trousers end above the ankle wraps, and where the wraps end. */
const HEM = 0.5;
const SOLE = 0.27;
/** The waist sash's height and its middle. */
const WAIST = { top: 1.12, bottom: 0.86 };
const WAIST_MID = (WAIST.top + WAIST.bottom) / 2;

/**
 * One trouser leg: a wide, loose tube from the hip down the thigh, bulging out over the calf and
 * gathered in at the hem, which rests on the ankle wrap below it. The wrap is a snug linen tube
 * with ridges where the strips cross.
 */
function trouserLeg(side: number, field: Field) {
  const leg = new THREE.Group();
  const tubeAt = (y: number, off: number, fold = 0): Ring => ({
    at: legAxis(side, y, HIP, ANKLE),
    u: X,
    v: Z,
    off,
    fold,
  });
  const loose = (y: number) => {
    const s = clamp((y - HEM) / (1 - HEM), 0, 1);
    return 0.05 + 0.15 * smoothstep(s, 0, 0.3) * (1 - 0.5 * smoothstep(s, 0.6, 1));
  };
  const pants = levels(1.0, HEM, 16).map((y, i, all) => {
    const hem = i === all.length - 1 ? -0.02 : 0;
    return tubeAt(y, loose(y) + hem, 0.008 * smoothstep((y - HEM) / (1 - HEM), 0, 0.3));
  });
  leg.add(tube(field, pants, twoSided(TROUSERS, "#e3a76c")));
  // The wrap: strips wound up the ankle, a ridge at each turn.
  const wraps = levels(HEM + 0.04, SOLE, 10).map((y, i) =>
    tubeAt(y, 0.034 + 0.008 * Math.sin((i * Math.PI) / 10)),
  );
  leg.add(tube(field, wraps, twoSided(LINEN, "#fff4da"), 48));
  return leg;
}

/** The part of the trousers on the body, from the waist down over the belly's lower part. */
function pelvis(model: PandaModel) {
  const rings = levels(1.02, 0.5, 12).map((y) => ({
    at: new THREE.Vector3(0, y, 0),
    u: X,
    v: Z,
    off: 0.05,
    fold: 0,
  }));
  return tube(model.torso, rings, twoSided(TROUSERS, "#e3a76c"), 96, 9);
}

/** The waist sash: a wide band round the hips, over the top of the trousers. */
function waistSash(below: Field) {
  const rings = levels(WAIST.top, WAIST.bottom, 8).map((y, i, all) => {
    const edge = Math.min(i, all.length - 1 - i) / 2;
    return {
      at: new THREE.Vector3(0, y, 0),
      u: X,
      v: Z,
      off: 0.075 + 0.035 * smoothstep(edge, 0, 1),
    };
  });
  const sashMesh = tube(below, rings, twoSided(SASH, "#6fb0b8"), 120, 0);
  return sashMesh;
}

/**
 * The sash's knot on the front of the left hip, with two ends hanging from it. Each end is a
 * strip fitted to the body's belly, so it lies on it, tapering to a cut tip.
 */
function sashKnot(model: PandaModel) {
  const group = new THREE.Group();
  const material = twoSided(SASH, "#6fb0b8");
  const spot = (angle: number, y: number) => {
    const dir = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
    const at = exit(model.torso, [0, y, 0], [dir.x, 0, dir.z]);
    return { at, dir };
  };
  const knotAngle = -0.42;
  const { at, dir } = spot(knotAngle, WAIST_MID);
  const centre = at.clone().addScaledVector(dir, 0.1);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), material);
  knot.scale.set(0.1, 0.085, 0.07);
  knot.position.copy(centre);
  knot.rotation.y = knotAngle;
  group.add(knot);
  for (const turn of [0.5, -0.5]) {
    const loop = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), material);
    loop.scale.set(0.09, 0.045, 0.05);
    loop.position
      .copy(centre)
      .addScaledVector(new THREE.Vector3(Math.cos(knotAngle), 0, -Math.sin(knotAngle)), turn * 0.1);
    loop.rotation.set(0, knotAngle, turn * 0.5);
    group.add(loop);
  }
  // The hanging ends: strips down the belly, one longer, spread a little apart.
  for (const { sway, length, wide } of [
    { sway: 0.1, length: 0.5, wide: 0.075 },
    { sway: -0.16, length: 0.38, wide: 0.07 },
  ]) {
    const positions: number[] = [];
    const indices: number[] = [];
    const steps = 8;
    for (let i = 0; i <= steps; i += 1) {
      const v = i / steps;
      const y = WAIST_MID - 0.04 - length * v;
      for (const across of [-1, 1]) {
        const angle = knotAngle + sway * v + (across * wide * (1 - 0.25 * v)) / 0.95;
        const { at: p, dir: d } = spot(angle, y);
        p.addScaledVector(d, 0.085 + 0.02 * v);
        positions.push(p.x, p.y, p.z);
      }
    }
    for (let i = 0; i < steps; i += 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    group.add(new THREE.Mesh(geometry, material));
  }
  group.traverse((o) => (o.castShadow = true));
  return group;
}

/** A linen wrap round a wrist: a snug band behind the paw with a ridge at each strip's turn. */
function wristWrap(wrist: Vec3, forearm: Vec3, field: Field) {
  const along = new THREE.Vector3(...forearm).normalize();
  const u = new THREE.Vector3().crossVectors(along, Y).normalize();
  const v = new THREE.Vector3().crossVectors(along, u).normalize();
  const rings = levels(0.05, 0.22, 8).map((back) => ({
    at: new THREE.Vector3(...wrist).addScaledVector(along, -back),
    u,
    v,
    off: 0.016,
  }));
  return tube(field, rings, twoSided(LINEN, "#fff4da"), 40, 0);
}

/**
 * The golden bamboo staff, standing upright: a cane `length` long split into segments by swollen
 * nodes, capped round at both ends, with a green leaf curling off the top node.
 */
function bambooStaff(length: number, environment: THREE.Texture | null) {
  const metal = gold(environment);
  const r = STAFF_R;
  const staff = new THREE.Group();
  const cane = new THREE.Mesh(new THREE.CapsuleGeometry(r, length - 2 * r, 8, 32), metal);
  staff.add(cane);
  const nodes = 5;
  for (let i = 1; i < nodes; i += 1) {
    const node = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, r * 0.32, 10, 40), metal);
    node.rotation.x = Math.PI / 2;
    node.position.y = -length / 2 + (length * i) / nodes;
    staff.add(node);
  }
  const leaf = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 12),
    new THREE.MeshPhysicalMaterial({ color: LEAF, roughness: 0.6, sheen: 0.3 }),
  );
  leaf.scale.set(0.2, 0.05, 0.075);
  leaf.position.set(0.17, length / 2 - length / nodes + 0.06, 0.02);
  leaf.rotation.set(0.2, 0.3, 0.5);
  staff.add(leaf);
  staff.traverse((o) => (o.castShadow = true));
  return staff;
}

/**
 * Dresses the Legend panda: trousers, sash and wraps, and the bamboo staff held upright in its
 * right paw's fist, its foot on the floor. Each piece is placed at rest in figure space and then
 * hung on its bone, so it rides that bone from there. The staff is returned so the scene can keep
 * it upright while the paw moves.
 */
export function dressPanda(
  model: PandaModel,
  bones: {
    body: THREE.Object3D;
    legs: readonly THREE.Object3D[];
    forearms: readonly THREE.Object3D[];
  },
  environment: THREE.Texture | null,
) {
  const hang = (piece: THREE.Object3D, bone: THREE.Object3D, boneAt: Vec3) => {
    piece.position.sub(new THREE.Vector3(...boneAt));
    bone.add(piece);
  };
  const fit = model.fit!;
  const worn = new THREE.Group();
  worn.add(pelvis(model), sashKnot(model));
  const legs = [-1, 1].map((side, i) => trouserLeg(side, fit.legs[i]!));
  legs.forEach((leg, i) => hang(leg, bones.legs[i]!, model.bones[8 + i]!.at));
  const union: Field = (x, y, z) =>
    Math.min(model.torso(x, y, z), fit.legs[0]!(x, y, z), fit.legs[1]!(x, y, z));
  worn.add(waistSash(union));
  hang(worn, bones.body, model.bones[1]!.at);
  [0, 1].forEach((i) =>
    hang(
      wristWrap(model.hands[i]!.wrist, fit.forearms[i]!, fit.arms[i]!),
      bones.forearms[i]!,
      model.bones[10 + i]!.at,
    ),
  );
  // Stood up through the right paw's fist. It hangs from a pivot in the fist, so the scene keeping
  // it upright turns it about the fist instead of swinging it out of the paw.
  const grip = new THREE.Group();
  grip.position.set(...model.staff!);
  // Its top stands a little over a cane's length above the wrist and its foot rests on the floor.
  const top = model.hands[1]!.wrist[1] + 1.2;
  const staff = bambooStaff(top, environment);
  staff.position.y = top / 2 - model.staff![1];
  grip.add(staff);
  hang(grip, bones.forearms[1]!, model.bones[11]!.at);
  return { staff: grip };
}
