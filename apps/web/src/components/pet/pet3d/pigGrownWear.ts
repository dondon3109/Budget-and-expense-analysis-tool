import * as THREE from "three";

import { cutSheet, ribbon, type Stitch } from "./pigGrownCloth";
import { SHOULDER, torso, type Field } from "./pigGrownShape";
import {
  ellipsoid,
  meshNeighbors,
  meshSdf,
  relaxMesh,
  roundCone,
  smax,
  smin,
  smooth,
  type SdfMesh,
} from "./sdfMesh";

// What the grown pig wears and stands on: an open black sleeveless leather vest, a knotted orange
// sash under the belly, loose dark pants gathered below the knee, and slim shins on dark split
// hooves. The vest and sash are cut from and laid on the body's own surface, so nothing sinks into
// it; the pants are a mesh of their own, skinned to the legs.

/** Each leg's hip (the right one), and where its shin and foot stand. */
export const HIP = [0.34, 1.33, 0] as const;
const LEG_X = 0.47;

const VEST = "#201C22";
const PIPING = "#1B171D";
const PANTS = "#2E2624";
const CUFF = "#2A2220";
const SASH = "#C5700F";
const HOOF = "#2A1F1E";

/** How high above the body the vest's leather lies. */
const VEST_LIFT = 0.045;
/** Half how wide the vest's front hangs open, by height: one smooth curve round the belly. */
const OPENING = new THREE.SplineCurve(
  [
    [1.5, 0.45],
    [1.9, 0.59],
    [2.3, 0.59],
    [2.65, 0.5],
    [3.0, 0.38],
    [3.35, 0.33],
  ].map(([y, half]) => new THREE.Vector2(y, half)),
).getPoints(100);

function opening(y: number) {
  return (OPENING.find((p) => p.x >= y) ?? OPENING[OPENING.length - 1]!).y;
}

/** Negative where the vest covers the body: all but the neck, the open front, and the armholes. */
const vestRegion: Field = (x, y, z) => {
  // Its hem tucks in behind the sash.
  const hem = 1.68 - 0.08 * smooth(0, 0.6, z) - y;
  const collar = Math.min(0.475 - Math.hypot(x, z + 0.07), y - 2.8);
  const front = Math.min(opening(y) - Math.abs(x), z + 0.02);
  // No wider than the arm, so the leather closes round it and no seam in the skin shows.
  const armhole =
    0.268 -
    Math.hypot(Math.abs(x) - SHOULDER[0] - 0.015, (y - SHOULDER[1] + 0.03) * 0.85, z - SHOULDER[2]);
  return Math.max(hem, collar, front, armhole);
};

/** One baggy trouser leg, from the hip to where it gathers below the knee. */
function trouserLeg(side: number): Field {
  const x0 = side * LEG_X;
  const thigh = roundCone([side * 0.33, 1.34, 0], [x0, 0.9, 0.02], 0.36, 0.305);
  const gather = roundCone([x0, 0.84, 0.02], [x0, 0.6, 0.02], 0.285, 0.165);
  return (x, y, z) => {
    const pouch = ellipsoid(x - x0, y - 0.86, z - 0.03, 0.315, 0.25, 0.325);
    const d = smin(smin(thigh(x, y, z), pouch, 0.12), gather(x, y, z), 0.08);
    // Soft folds where the cloth is drawn into its cuff.
    const fold = Math.sin(Math.atan2(z, x - x0) * 9) * 0.012;
    return d + fold * smooth(0.95, 0.72, y) * smooth(0.55, 0.64, y);
  };
}

const legL = trouserLeg(-1);
const legR = trouserLeg(1);

const pants: Field = (x, y, z) => {
  const seat = ellipsoid(x, y - 1.4, z - 0.01, 0.74, 0.4, 0.57);
  // Cut lower in front, so the belly hangs over the sash with no cloth above it.
  const top = 1.69 - 0.11 * smooth(0, 0.6, z);
  const hips = smax(smin(torso(x, y, z) - 0.035, seat, 0.1), y - top, 0.04);
  const d = smin(hips, smin(legL(x, y, z), legR(x, y, z), 0.05), 0.1);
  return smax(d, 0.56 - y, 0.03);
};

/** What the sash is tied round. */
const waist: Field = (x, y, z) => Math.min(torso(x, y, z), pants(x, y, z));

/** The point where a ray from `from` along `dir` (starting inside) leaves `field`, and its normal. */
function exit(field: Field, from: THREE.Vector3, dir: THREE.Vector3) {
  let near = 0;
  let far = 1.6;
  const at = new THREE.Vector3();
  for (let i = 0; i < 24; i += 1) {
    const mid = (near + far) / 2;
    at.copy(from).addScaledVector(dir, mid);
    if (field(at.x, at.y, at.z) < 0) near = mid;
    else far = mid;
  }
  at.copy(from).addScaledVector(dir, near);
  const h = 0.004;
  const normal = new THREE.Vector3(
    field(at.x + h, at.y, at.z) - field(at.x - h, at.y, at.z),
    field(at.x, at.y + h, at.z) - field(at.x, at.y - h, at.z),
    field(at.x, at.y, at.z + h) - field(at.x, at.y, at.z - h),
  ).normalize();
  return { at, normal };
}

function meshed(
  field: Field,
  min: [number, number, number],
  max: [number, number, number],
  cell: number,
) {
  const mesh = meshSdf(field, min, max, cell);
  relaxMesh(mesh, meshNeighbors(mesh.indices, mesh.positions.length / 3), 2, 1);
  return mesh;
}

function geometryOf({ positions, normals, indices }: SdfMesh) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}

function vestShapes() {
  const body = meshed(torso, [-1.12, 1.5, -0.72], [1.12, 3.25, 1.0], 0.034);
  const { geometry, loops } = cutSheet(body, vestRegion, VEST_LIFT);
  const piping = loops.map((loop) =>
    ribbon(
      loop
        .filter((_, i) => i % 3 === 0)
        .map(({ at, normal }) => ({
          at: at.clone().addScaledVector(normal, -0.008),
          normal,
          wide: 0.037,
          thick: 0.037,
        })),
      true,
      8,
    ),
  );
  return { sheet: geometry, piping };
}

/** The sash round the waist, dipping in front under the belly, its knot, and its two ends. */
function sashShapes() {
  const rings = 72;
  const height = (a: number) => 1.66 - 0.09 * Math.max(Math.cos(a), 0) ** 2;
  const radial = (i: number) => {
    const a = (i / rings) * Math.PI * 2;
    return new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  };
  // How far out the body and pants reach all across the band, evened out round the waist, so the
  // sash lies on them as one smooth loop.
  let reach = Array.from({ length: rings }, (_, i) => {
    const y = height((i / rings) * Math.PI * 2);
    const dir = radial(i);
    return Math.max(
      ...[-0.09, -0.04, 0, 0.04, 0.09].map((dy) => {
        const { at } = exit(waist, new THREE.Vector3(0, y + dy, 0), dir);
        return Math.hypot(at.x, at.z);
      }),
    );
  });
  for (let pass = 0; pass < 4; pass += 1)
    reach = reach.map(
      (r, i) => (reach[(i + rings - 1) % rings]! + 2 * r + reach[(i + 1) % rings]!) / 4,
    );
  const band = (rise: number, wide: number, thick: number, off: number, twist: number) =>
    ribbon(
      reach.map((r, i): Stitch => {
        const a = (i / rings) * Math.PI * 2;
        const normal = radial(i);
        const at = normal.clone().multiplyScalar(r + off);
        at.y = height(a) + rise + Math.sin(a * 2) * twist;
        return { at, normal, wide, thick };
      }),
      true,
    );
  const front = (x: number, y: number) => {
    const { at } = exit(waist, new THREE.Vector3(x, y, 0), new THREE.Vector3(0, 0, 1));
    return at;
  };
  const knotAt = front(0.17, 1.56).add(new THREE.Vector3(0, 0, 0.1));
  /** An end hanging from the knot, widening to a soft cut edge, lying on the pants. */
  const tail = (dx: number, length: number, wide: number) => {
    let z = knotAt.z;
    return ribbon(
      Array.from({ length: 14 }, (_, i): Stitch => {
        const s = i / 13;
        const x = knotAt.x + dx * s ** 0.8;
        const y = knotAt.y - length * s;
        // It hangs from the knot: falling in toward the legs, never cutting through them.
        z = Math.max(z - 0.022, front(x, y).z + 0.035);
        return {
          at: new THREE.Vector3(x, y, z),
          normal: new THREE.Vector3(dx * 0.6, 0.1, 1).normalize(),
          wide: (0.045 + (wide - 0.045) * s) * (s > 0.99 ? 0.7 : 1),
          thick: 0.026 + 0.008 * Math.sin(s * 9),
        };
      }),
    );
  };
  return {
    cloth: [
      band(0, 0.1, 0.038, 0.022, 0.004),
      band(0.02, 0.034, 0.032, 0.047, 0.022),
      tail(-0.1, 0.5, 0.11),
      tail(0.15, 0.55, 0.128),
    ],
    knot: knotAt,
  };
}

/** A shin in the skin's color (with the attributes its material reads) on a dark split hoof. */
function footShapes(side: number) {
  const x0 = side * LEG_X;
  const shinCone = roundCone([x0, 0.72, 0.02], [x0 * 1.02, 0.22, 0.05], 0.135, 0.105);
  const shin = meshed(shinCone, [x0 - 0.2, 0.08, -0.18], [x0 + 0.2, 0.86, 0.24], 0.024);
  const collar = roundCone([x0 * 1.02, 0.24, 0.05], [x0 * 1.02, 0.15, 0.06], 0.117, 0.14);
  const toes = [-1, 1].map((k) =>
    roundCone(
      [x0 * 1.02 + k * 0.058, 0.115, 0.06],
      [x0 * 1.08 + k * 0.078, 0.058, 0.31],
      0.092,
      0.048,
    ),
  );
  const hoof = meshed(
    (x, y, z) =>
      smax(
        Math.min(
          smin(collar(x, y, z), toes[0]!(x, y, z), 0.04),
          smin(collar(x, y, z), toes[1]!(x, y, z), 0.04),
        ),
        -y,
        0.025,
      ),
    [x0 - 0.3, -0.04, -0.14],
    [x0 + 0.3, 0.44, 0.44],
    0.016,
  );
  return { shin, hoof: geometryOf(hoof) };
}

let shapes: ReturnType<typeof build> | null = null;

function build() {
  const trousers = meshed(pants, [-0.95, 0.48, -0.74], [0.95, 1.78, 0.98], 0.029);
  const count = trousers.positions.length / 3;
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  for (let v = 0; v < count; v += 1) {
    const x = trousers.positions[v * 3]!;
    const y = trousers.positions[v * 3 + 1]!;
    // Below the seat each leg follows its own bone; the crotch between them stays with the body.
    const leg = smooth(1.36, 0.95, y) * smooth(0.0, 0.2, Math.abs(x));
    index.set([1, x < 0 ? 8 : 9, 0, 0], v * 4);
    weight.set([1 - leg, leg, 0, 0], v * 4);
  }
  const trouserGeometry = geometryOf(trousers);
  trouserGeometry.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
  trouserGeometry.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
  return {
    vest: vestShapes(),
    sash: sashShapes(),
    trousers: trouserGeometry,
    feet: [footShapes(-1), footShapes(1)],
  };
}

/** A soft fabric or leather: matte, with a little of its own color back so its shade stays warm. */
export function fabric(color: string, roughness: number, sheen: string) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    sheen: 0.3,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(sheen),
    emissive: color,
    emissiveIntensity: 0.22,
    side: THREE.DoubleSide,
  });
}

/**
 * Dresses the grown pig: each piece hangs on the bone it moves with, and the pants are skinned to
 * the figure's skeleton. `skin` colors the shins, `skinColor` as the body does.
 */
export function wearClothes(
  bones: {
    root: THREE.Object3D;
    head: THREE.Object3D;
    body: THREE.Object3D;
    legs: THREE.Object3D[];
  },
  skin: THREE.SkinnedMesh,
  skinColor: THREE.Color,
) {
  shapes ??= build();
  const { vest, sash, trousers, feet } = shapes;
  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = true;
    return m;
  };

  const leather = fabric(VEST, 0.42, "#5A5362");
  const piping = fabric(PIPING, 0.34, "#4C4553");
  bones.body.add(mesh(vest.sheet, leather));
  for (const edge of vest.piping) bones.body.add(mesh(edge, piping));

  const orange = fabric(SASH, 0.72, "#FFC46B");
  orange.emissiveIntensity = 0.12;
  for (const piece of sash.cloth) bones.body.add(mesh(piece, orange));
  const knot = mesh(new THREE.SphereGeometry(1, 32, 16), orange);
  knot.scale.set(0.125, 0.105, 0.085);
  knot.position.copy(sash.knot);
  knot.rotation.z = -0.3;
  const wrap = mesh(new THREE.TorusGeometry(0.08, 0.038, 14, 32), orange);
  wrap.position.copy(sash.knot).add(new THREE.Vector3(0.008, 0, 0.012));
  wrap.rotation.set(0, 0.7, 0.45);
  bones.body.add(knot, wrap);

  const cloth = fabric(PANTS, 0.85, "#776760");
  const legs = new THREE.SkinnedMesh(trousers, cloth);
  legs.castShadow = true;
  legs.frustumCulled = false;
  bones.root.add(legs);
  legs.bind(skin.skeleton, skin.bindMatrix);

  const cuffs = fabric(CUFF, 0.7, "#776760");
  feet.forEach(({ shin, hoof }, i) => {
    const side = i === 0 ? -1 : 1;
    const leg = bones.legs[i]!;
    const at = new THREE.Vector3(side * HIP[0], HIP[1], HIP[2]);
    const hang = (piece: THREE.Mesh) => {
      piece.position.sub(at);
      leg.add(piece);
    };
    // The skin's material reads a color, a hoof field, and a crease per vertex.
    const geometry = geometryOf(shin);
    const size = shin.positions.length;
    const color = new Float32Array(size);
    for (let v = 0; v < size; v += 3) skinColor.toArray(color, v);
    geometry.setAttribute("color", new THREE.BufferAttribute(color, 3));
    geometry.setAttribute("hoof", new THREE.BufferAttribute(new Float32Array(size), 3));
    geometry.setAttribute("crease", new THREE.BufferAttribute(new Float32Array(size), 3));
    hang(mesh(geometry, skin.material as THREE.Material));
    hang(
      mesh(
        hoof,
        new THREE.MeshPhysicalMaterial({
          color: HOOF,
          roughness: 0.32,
          clearcoat: 0.6,
          clearcoatRoughness: 0.2,
        }),
      ),
    );
    const cuff = mesh(new THREE.TorusGeometry(0.15, 0.045, 16, 40), cuffs);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(side * LEG_X, 0.6, 0.02);
    hang(cuff);
  });
}
