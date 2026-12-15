import * as THREE from "three";

import type { Field, PandaModel } from "./panda/pandaShape";
import { smin } from "./panda/sdfMesh";
import { NECK } from "./pigGrown";
import type { Lay } from "./pigGrownArm";

// The Legend pig's outfit, after the SVG figure's (figures.ts): a little charcoal top hat with a
// gold band, and a purple satin sash from the left shoulder to the right hip with a gold medallion
// on the chest. No coin hangs from the resting hoof: at the hip it stood outside the outline. Each
// piece is a rigid mesh riding one bone (the hat the head, the sash the body), so it moves with
// the part it sits on, hop and wave included. The sash is fitted to the body's own distance field, so it
// lies on the belly however the body is shaped, and rides up over the waving arm's root.

const GOLD = "#E9B53F";
const SASH = "#6E3483";
const HAT = "#34303C";

type Vec3 = readonly [number, number, number];

/** A matte clay-like material for the hat and sash, with a soft cloth sheen. */
function cloth(color: string, sheen: string) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.78,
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
 * The top hat, on the skull's crown between the ears, tipped a touch back and to the viewer's
 * right. A lathed profile: a brim curling up at its edge, a crown flaring a little toward its
 * rounded top, and a gold band round its foot.
 */
function topHat(model: PandaModel, environment: THREE.Texture | null) {
  // Sized to the gap between the ears: in proportion to how far apart their roots stand.
  const s = model.bones[4]!.at[0] * 1.5;
  const crown = exit(model.skull, [0, model.bones[2]!.at[1], 0.02], [0, 1, 0]);
  const brim = 0.56 * s;
  const r = 0.36 * s;
  const tall = 0.62 * s;
  const profile = [
    [0, 0],
    [brim * 0.7, -0.005],
    [brim * 0.97, 0.008],
    [brim, 0.03 * s],
    [brim * 0.95, 0.05 * s],
    [brim * 0.8, 0.04 * s],
    [r * 1.02, 0.045 * s],
    [r, 0.08 * s],
    [r * 1.05, tall - 0.04 * s],
    [r * 1.02, tall],
    [r * 0.85, tall + 0.012 * s],
    [0, tall + 0.014 * s],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const hat = new THREE.Group();
  hat.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 64), cloth(HAT, "#8d84a3")));
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 1.035, r * 1.015, 0.1 * s, 64, 1, true),
    gold(environment),
  );
  band.position.y = 0.13 * s;
  hat.add(band);
  // Seated just into the crown and tipped only a little, so the brim rests on the head all round
  // and its back edge never sinks into the skull, which left it a sliver floating off the crown.
  hat.position.copy(crown).add(new THREE.Vector3(0, -0.1 * s, 0));
  hat.rotation.set(-0.07, 0, -0.12);
  hat.traverse((o) => (o.castShadow = true));
  return hat;
}

/**
 * The sash: a satin band running round the body in a tilted plane, from the viewer's left
 * shoulder down across the belly to the right hip and round the back. Each cross-section is a
 * flat rounded strip laid on the body's surface, so it closes on itself with no ends, hugs the
 * belly, and passes under the arms where they meet the body. `drape` lays it over the waving
 * arm's root (null: back to rest).
 */
function sash(model: PandaModel, environment: THREE.Texture | null) {
  // The skin's own surface, neck included, so the band never sinks under the chin and ends there.
  const body: Field = (x, y, z) => smin(model.torso(x, y, z), model.skull(x, y, z), NECK);
  const left = model.shoulders[0]!;
  const right = model.bones[9]!.at;
  // Its heights are shares of the torso, hip (0) to shoulder (1).
  const height = (share: number) => right[1] + (left[1] - right[1]) * share;
  // It starts on top of the shoulder, inboard of the arm's root, so it reads as worn over the
  // shoulder rather than as a belt. It ends high enough on the hip to cross above the tail.
  const from = new THREE.Vector3(left[0] * 0.7, height(1.1), 0);
  const to = new THREE.Vector3(right[0] * 1.9, height(0.53), 0);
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
  // Each vertex's point on the body, its normal there, and how far off the body it stands.
  const laid: { at: THREE.Vector3; normal: THREE.Vector3; off: number }[] = [];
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
      laid.push({ at, normal: gradient(body, at), off: up + lift * 0.4 });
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
  const position = new THREE.Float32BufferAttribute(laid.length * 3, 3);
  geometry.setAttribute("position", position);
  geometry.setIndex(indices);
  const p = new THREE.Vector3();
  const normal = new THREE.Vector3();
  let draped = true;
  const drape = (lay: Lay | null) => {
    if (!lay && !draped) return;
    draped = lay !== null;
    laid.forEach((vertex, v) => {
      p.copy(vertex.at);
      normal.copy(vertex.normal);
      lay?.(p, normal);
      p.addScaledVector(normal, vertex.off);
      position.setXYZ(v, p.x, p.y, p.z);
    });
    position.needsUpdate = true;
    geometry.computeVertexNormals();
  };
  drape(null);
  const band = new THREE.Group();
  const strip = new THREE.Mesh(geometry, cloth(SASH, "#8a559e"));
  strip.castShadow = true;
  // It moves off its rest bounds over the shoulder; never cull it.
  strip.frustumCulled = false;
  band.add(strip);
  if (medal) {
    const piece = medallion(0.15, environment);
    piece.position.copy(medal.at).addScaledVector(medal.normal, lift * 1.6);
    piece.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), medal.normal);
    band.add(piece);
  }
  return { band, drape };
}

/**
 * A round gold piece facing +z: a disc with a raised rim and a raised inner ring, for the sash's
 * medallion.
 */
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
 * Dresses the Legend pig: the hat on its head and the sash on its body. Each piece is placed at
 * rest in figure space and then hung on its bone, so it rides that bone from there.
 */
export function dressPig(
  model: PandaModel,
  bones: { head: THREE.Object3D; body: THREE.Object3D },
  environment: THREE.Texture | null,
) {
  const hang = (piece: THREE.Object3D, bone: THREE.Object3D, boneAt: Vec3) => {
    piece.position.sub(new THREE.Vector3(...boneAt));
    bone.add(piece);
  };
  hang(topHat(model, environment), bones.head, model.bones[2]!.at);
  const { band, drape } = sash(model, environment);
  hang(band, bones.body, model.bones[1]!.at);
  return { drape };
}
