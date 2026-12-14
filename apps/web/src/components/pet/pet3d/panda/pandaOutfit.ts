import * as THREE from "three";

import { STAFF_R } from "./pandaHand";
import type { Field, PandaModel } from "./pandaShape";
import { smin } from "./sdfMesh";

// The Legend panda's outfit, after the SVG figure's (figures.ts): a woven straw hat, a red satin
// sash from the left shoulder to the right hip with a gold medallion on the chest, and a golden
// bamboo staff held upright in the right hand. Each piece is a rigid mesh riding one bone (the hat
// the head, the sash the body, the staff the right forearm), so it moves with the part it sits on,
// hop and wave included. The sash is fitted to the body's own distance field, so it lies on the
// belly however the body is shaped.
//
// PROTOTYPE: built the same way as the Legend pig's outfit (pigOutfit.ts); the shared pieces (the
// sash, the gold, the ray to the surface) move into one module once both are approved.

const GOLD = "#E9B53F";
const SASH = "#C8443C";
const STRAW = "#DDB25C";
const STRAW_BAND = "#8A5A22";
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

function gradient(field: Field, p: THREE.Vector3): THREE.Vector3 {
  const h = 0.002;
  return new THREE.Vector3(
    field(p.x + h, p.y, p.z) - field(p.x - h, p.y, p.z),
    field(p.x, p.y + h, p.z) - field(p.x, p.y - h, p.z),
    field(p.x, p.y, p.z + h) - field(p.x, p.y, p.z - h),
  ).normalize();
}

/**
 * The straw hat: a shallow cone seated on the crown of the head. A lathed profile: straight straw
 * sides down to a thin rolled edge, and an underside that runs back down to sit on the head. The
 * brim rests level over the ears at its sides and bends down front and back to follow the head, so
 * the ears stay beneath the straw and no daylight shows under it. A darker woven band lies flat on
 * the cone round the crown.
 */
function strawHat(model: PandaModel) {
  const crown = exit(model.skull, [0, model.bones[2]!.at[1], -0.05], [0, 1, 0]);
  // Heights are from the top of the head.
  const brim = 0.74;
  const [tip, edge] = [0.42, 0.1];
  /** The cone's height `t` of the way out to the brim, its sides bowed in a touch. */
  const cone = (t: number) => tip + (edge - tip) * t - 0.03 * Math.sin(Math.PI * t);
  const profile: [number, number][] = [];
  for (let i = 0; i <= 10; i += 1) profile.push([(brim * i) / 10, cone(i / 10)]);
  profile.push(
    [brim * 1.012, edge - 0.015],
    [brim * 0.985, edge - 0.032],
    [brim * 0.75, 0.02],
    // Where it rests on the head, inside the ears.
    [0.36, -0.08],
    [0.2, -0.02],
    [0, -0.01],
  );
  const hat = new THREE.Group();
  hat.add(
    new THREE.Mesh(
      new THREE.LatheGeometry(
        // A lathe faces outward only for a profile running upward, so this one runs from the
        // middle of the underside round the brim to the tip.
        profile.reverse().map(([x, y]) => new THREE.Vector2(x, y)),
        96,
      ),
      // A little glow of its own, or the key light grazing its top leaves the straw olive.
      Object.assign(cloth(STRAW, "#fff1cc", 0.85), {
        emissive: new THREE.Color(STRAW),
        emissiveIntensity: 0.12,
      }),
    ),
  );
  // The woven band where the crown narrows: a strip of the cone itself, standing a hair proud of
  // it, so it lies flat on the straw instead of floating round it as a ring.
  const lift = 0.005;
  const band = new THREE.Mesh(
    new THREE.LatheGeometry(
      [0.54, 0.47, 0.4, 0.4, 0.54].map(
        (t, i) => new THREE.Vector2(brim * t, cone(t) + (i < 3 ? lift : -lift)),
      ),
      96,
    ),
    cloth(STRAW_BAND, "#d9a95a"),
  );
  hat.add(band);
  // Bent down front and back, the more the farther out.
  for (const { geometry } of hat.children as THREE.Mesh[]) {
    const at = geometry.getAttribute("position");
    for (let i = 0; i < at.count; i += 1) at.setY(i, at.getY(i) - 0.22 * (at.getZ(i) / brim) ** 2);
    geometry.computeVertexNormals();
  }
  hat.position.copy(crown).add(new THREE.Vector3(0, -0.04, 0));
  hat.traverse((o) => (o.castShadow = true));
  return hat;
}

/**
 * The sash: a satin band running round the body in a tilted plane, from the viewer's left
 * shoulder down across the belly to the right hip and round the back. Each cross-section is a
 * flat rounded strip laid on the body's surface (`model.torso`), so the band hugs the belly, and
 * passes under the arms where they meet the body.
 */
function sash(model: PandaModel, environment: THREE.Texture | null) {
  // It lies on the body with the neck's blend up into the head, so it never sinks under the chin
  // and ends there.
  const body: Field = (x, y, z) => smin(model.torso(x, y, z), model.skull(x, y, z), 0.22);
  const left = model.shoulders[0]!;
  const right = model.bones[9]!.at;
  // It starts high on the shoulder's slope, just under the head (measured from the head's bone, not
  // the arm's shoulder, which on a hugging arm sits up by the head), so it reads as worn over the
  // shoulder rather than as a belt, and its top runs over the shoulder in the open, not into the
  // head, which would cut it off there.
  const from = new THREE.Vector3(left[0] * 0.7, model.bones[2]!.at[1] - 0.2, 0);
  const to = new THREE.Vector3(right[0] * 1.9, right[1] + 0.32, 0);
  const center = from.clone().lerp(to, 0.5);
  const along = to.clone().sub(from).normalize();
  const depth = new THREE.Vector3(0, 0, 1);
  const across = new THREE.Vector3().crossVectors(along, depth).normalize();
  const width = 0.125;
  const lift = 0.03;
  // The strip's cross-section: across the band and off the surface, rounded at the edges.
  const section: [number, number][] = [];
  for (let i = 0; i <= 6; i += 1) {
    const a = Math.PI / 2 - (Math.PI * i) / 6;
    section.push([width - 0.02 + 0.02 * Math.cos(a), lift * Math.sin(a)]);
  }
  for (let i = 0; i <= 6; i += 1) {
    const a = -Math.PI / 2 - (Math.PI * i) / 6;
    section.push([-width + 0.02 + 0.02 * Math.cos(a), lift * Math.sin(a)]);
  }
  const rings = 160;
  const positions: number[] = [];
  const indices: number[] = [];
  let medal: { at: THREE.Vector3; normal: THREE.Vector3 } | null = null;
  for (let i = 0; i < rings; i += 1) {
    const angle = (2 * Math.PI * i) / rings;
    const dir = along
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(depth, Math.sin(angle));
    for (const [off, up] of section) {
      const start = center.clone().addScaledVector(across, off);
      const at = exit(body, [start.x, start.y, start.z], [dir.x, dir.y, dir.z]);
      const normal = gradient(body, at);
      at.addScaledVector(normal, up + lift * 0.4);
      positions.push(at.x, at.y, at.z);
    }
    // The medallion sits where the band crosses the upper chest, on the viewer's left.
    if (!medal && angle > Math.PI * 0.6) {
      const at = exit(body, [center.x, center.y, center.z], [dir.x, dir.y, dir.z]);
      medal = { at, normal: gradient(body, at) };
    }
  }
  const n = section.length;
  for (let i = 0; i < rings; i += 1)
    for (let j = 0; j < n; j += 1) {
      const a = i * n + j;
      const b = ((i + 1) % rings) * n + j;
      const c = ((i + 1) % rings) * n + ((j + 1) % n);
      const d = i * n + ((j + 1) % n);
      indices.push(a, b, d, b, c, d);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const band = new THREE.Group();
  const strip = new THREE.Mesh(geometry, cloth(SASH, "#e8857a"));
  strip.castShadow = true;
  band.add(strip);
  if (medal) {
    const piece = medallion(0.15, environment);
    piece.position.copy(medal.at).addScaledVector(medal.normal, lift * 1.6);
    piece.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), medal.normal);
    band.add(piece);
  }
  return band;
}

/** A round gold piece facing +z: a disc with a raised rim and a raised inner ring. */
function medallion(radius: number, environment: THREE.Texture | null) {
  const metal = gold(environment);
  const thick = radius * 0.22;
  const piece = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thick, 64), metal);
  disc.rotation.x = Math.PI / 2;
  piece.add(disc);
  for (const [ring, tube] of [
    [radius * 0.93, radius * 0.08],
    [radius * 0.55, radius * 0.06],
  ] as const)
    for (const face of [-1, 1]) {
      const torus = new THREE.Mesh(new THREE.TorusGeometry(ring, tube, 12, 64), metal);
      torus.position.z = (face * thick) / 2;
      piece.add(torus);
    }
  piece.traverse((o) => (o.castShadow = true));
  return piece;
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
 * Dresses the Legend panda: the straw hat on its head, the sash on its body, and the bamboo staff
 * held upright in its right paw's fist, its foot on the floor. Each piece is placed at rest in
 * figure space and then hung on its bone, so it rides that bone from there. The staff is returned
 * so the scene can keep it upright while the paw moves.
 */
export function dressPanda(
  model: PandaModel,
  bones: { head: THREE.Object3D; body: THREE.Object3D; forearm: THREE.Object3D },
  environment: THREE.Texture | null,
) {
  const hang = (piece: THREE.Object3D, bone: THREE.Object3D, boneAt: Vec3) => {
    piece.position.sub(new THREE.Vector3(...boneAt));
    bone.add(piece);
  };
  hang(strawHat(model), bones.head, model.bones[2]!.at);
  hang(sash(model, environment), bones.body, model.bones[1]!.at);
  // Stood up through the right paw's fist. It hangs from a pivot in the fist, so the scene keeping
  // it upright turns it about the fist instead of swinging it out of the paw.
  const grip = new THREE.Group();
  grip.position.set(...model.staff!);
  // Its top stands a little over a cane's length above the wrist and its foot rests on the floor.
  const top = model.hands[1]!.wrist[1] + 1.2;
  const staff = bambooStaff(top, environment);
  staff.position.y = top / 2 - model.staff![1];
  grip.add(staff);
  hang(grip, bones.forearm, model.bones[11]!.at);
  return { staff: grip };
}
