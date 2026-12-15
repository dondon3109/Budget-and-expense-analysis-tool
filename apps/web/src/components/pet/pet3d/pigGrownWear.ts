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
// sash under the belly, loose dark pants with a cuff band below the knee, and slim shins on dark split
// hooves. The vest and sash are cut from and laid on the body's own surface, so nothing sinks into
// it; the pants are a mesh of their own, skinned to the legs.

/** Each leg's hip (the right one), and where its shin and foot stand. */
export const HIP = [0.34, 1.33, 0] as const;
const LEG_X = 0.47;

const VEST = "#2B2529";
const PIPING = "#241F25";
const LINING = "#171215";
const PANTS = "#2E2624";
const CUFF = "#3B2E28";
const SASH = "#C5700F";
const HOOF = "#2B1F1A";

/** How high above the body the vest's leather lies. */
const VEST_LIFT = 0.045;
/** A smooth curve through (height, value) points, read at a height. */
function byHeight(points: [number, number][]) {
  const samples = new THREE.SplineCurve(points.map(([y, v]) => new THREE.Vector2(y, v))).getPoints(
    100,
  );
  return (y: number) => (samples.find((p) => p.x >= y) ?? samples[samples.length - 1]!).y;
}

/**
 * Half how wide the vest's front hangs open, by height: one smooth line from the neck out to the
 * flanks, so the belly is bare and stands out in front of the leather.
 */
const opening = byHeight([
  [1.5, 0.66],
  [1.85, 0.75],
  [2.15, 0.77],
  [2.45, 0.65],
  [2.75, 0.52],
  [3.0, 0.43],
  [3.35, 0.36],
]);

/**
 * How the leather hangs: straight down from the shoulders, a flat-sided tube clear of the body's
 * flanks, so it never wraps round the belly.
 */
const hang: Field = (x, y, z) => {
  const half = 0.73 + 0.13 * smooth(1.7, 2.08, y) - 0.08 * smooth(2.15, 2.6, y);
  const q = ((x / half) ** 4 + ((z + 0.05) / 0.56) ** 4) ** 0.25;
  return smax(smax((q - 1) * 0.56, y - 2.55, 0.3), 1.45 - y, 0.05);
};
const drape: Field = (x, y, z) => smin(torso(x, y, z), hang(x, y, z), 0.07);

/** Negative where the vest covers: all but the neck, the open front, and the armholes. */
const vestRegion: Field = (x, y, z) => {
  // Its hem tucks in behind the sash.
  const hem = 1.68 - 0.08 * smooth(0, 0.6, z) - y;
  const collar = Math.min(0.545 - Math.hypot(x, z + 0.05), y - 2.8);
  const front = Math.min(opening(y) - Math.abs(x), z + 0.02);
  // No wider than the arm, so the leather closes round it and no seam in the skin shows.
  const armhole =
    0.268 -
    Math.hypot(Math.abs(x) - SHOULDER[0] - 0.015, (y - SHOULDER[1] + 0.03) * 0.85, z - SHOULDER[2]);
  return Math.max(hem, collar, front, armhole);
};

/** One loose trouser leg, falling nearly straight from the hip to its cuff below the knee. */
function trouserLeg(side: number): Field {
  const x0 = side * LEG_X;
  const thigh = roundCone([side * 0.33, 1.34, 0], [x0, 0.98, 0.02], 0.37, 0.275);
  const calf = roundCone([x0, 0.98, 0.02], [x0 * 1.02, 0.66, 0.03], 0.275, 0.235);
  return (x, y, z) => {
    const d = smin(thigh(x, y, z), calf(x, y, z), 0.1);
    const round = Math.atan2(z, x - x0);
    // A few soft folds: creases across the knee, and the cloth drawn into its cuff.
    const knee =
      Math.sin(y * 34 + round * 2 * side) * 0.007 * smooth(0.2, 0.05, Math.abs(y - 0.93));
    const drawn = Math.sin(round * 7) * 0.012 * smooth(0.92, 0.8, y) * smooth(0.68, 0.76, y);
    return d + knee + drawn;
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
  return smax(d, 0.62 - y, 0.03);
};

/** What the sash is tied round: the body, its pants, and the vest's hem behind. */
const waist: Field = (x, y, z) =>
  Math.min(torso(x, y, z), pants(x, y, z), Math.max(drape(x, y, z) - VEST_LIFT, z - 0.36));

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
  const body = meshed(drape, [-1.12, 1.5, -0.72], [1.12, 3.25, 1.08], 0.034);
  const { geometry, loops } = cutSheet(body, vestRegion, VEST_LIFT);
  const piping = loops.map((loop) =>
    ribbon(
      loop
        .filter((_, i) => i % 3 === 0)
        .map(({ at, normal }) => ({
          at: at.clone().addScaledVector(normal, -0.008),
          normal,
          wide: 0.024,
          thick: 0.024,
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
        // Gathered cloth: it swells and pinches round the waist.
        const fold = Math.sin(a * 7 + rise * 90);
        at.y = height(a) + rise + Math.sin(a * 2) * twist + fold * 0.006;
        return { at, normal, wide: wide * (1 + 0.1 * fold), thick: thick * (1 + 0.16 * fold) };
      }),
      true,
    );
  const front = (x: number, y: number) => {
    const { at } = exit(waist, new THREE.Vector3(x, y, 0), new THREE.Vector3(0, 0, 1));
    return at;
  };
  const knotAt = front(0.17, 1.56).add(new THREE.Vector3(0, 0, 0.1));
  /** An end hanging from the knot, fanning out to a slack cut edge, lying on the pants. */
  const tail = (dx: number, length: number, wide: number, across: number, lift: number) => {
    let z = knotAt.z;
    return ribbon(
      Array.from({ length: 16 }, (_, i): Stitch => {
        const s = i / 15;
        const x = knotAt.x + dx * s ** 0.8 + Math.sin(s * 5) * 0.014 + across * s;
        const y = knotAt.y - length * s;
        // It hangs from the knot: falling in toward the legs, never cutting through them.
        z = Math.max(z - 0.018, front(x, y).z + 0.04);
        return {
          at: new THREE.Vector3(x, y, z + lift),
          normal: new THREE.Vector3(dx * 0.6 + Math.sin(s * 7) * 0.25, 0.1, 1).normalize(),
          wide: (0.045 + (wide - 0.045) * s ** 0.8) * (s > 0.99 ? 0.82 : 1),
          thick: 0.022 + 0.007 * Math.sin(s * 11),
        };
      }),
    );
  };
  return {
    cloth: [
      band(0, 0.108, 0.038, 0.036, 0.004),
      band(0.032, 0.04, 0.03, 0.062, 0.02),
      band(-0.038, 0.038, 0.028, 0.06, -0.016),
      tail(-0.11, 0.46, 0.125, 0, 0),
      // Each end's own fold, a ridge down it.
      tail(-0.11, 0.43, 0.045, -0.03, 0.014),
      tail(0.17, 0.52, 0.145, 0, 0.006),
      tail(0.17, 0.49, 0.05, 0.035, 0.022),
    ],
    knot: knotAt,
  };
}

/** A shin in the skin's color (with the attributes its material reads) on a dark split hoof. */
function footShapes(side: number) {
  const x0 = side * LEG_X;
  const shinCone = roundCone([x0, 0.74, 0.02], [x0 * 1.02, 0.22, 0.05], 0.165, 0.128);
  const shin = meshed(shinCone, [x0 - 0.22, 0.06, -0.2], [x0 + 0.22, 0.92, 0.26], 0.024);
  const collar = roundCone([x0 * 1.02, 0.24, 0.05], [x0 * 1.02, 0.15, 0.06], 0.14, 0.158);
  const toes = [-1, 1].map((k) =>
    roundCone(
      [x0 * 1.02 + k * 0.058, 0.115, 0.06],
      [x0 * 1.08 + k * 0.078, 0.058, 0.31],
      0.102,
      0.054,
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
  const trousers = meshed(pants, [-0.95, 0.54, -0.74], [0.95, 1.78, 1.02], 0.029);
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

  // Soft leather: little shine, a gentle sheen where it turns away.
  const [leather, piping] = [VEST, PIPING].map((color) => {
    const material = fabric(color, 0.74, "#6F6062");
    material.sheen = 0.4;
    material.specularIntensity = 0.35;
    material.envMapIntensity = 0.45;
    return material;
  }) as [THREE.MeshPhysicalMaterial, THREE.MeshPhysicalMaterial];
  // The inside is a dark suede, so the gap beside the belly reads as shade.
  leather.side = THREE.FrontSide;
  const lining = new THREE.MeshStandardMaterial({
    color: LINING,
    roughness: 1,
    envMapIntensity: 0.2,
    side: THREE.BackSide,
  });
  bones.body.add(mesh(vest.sheet, leather), mesh(vest.sheet, lining));
  for (const edge of vest.piping) bones.body.add(mesh(edge, piping));

  const orange = fabric(SASH, 0.72, "#FFC46B");
  orange.emissiveIntensity = 0.12;
  for (const piece of sash.cloth) bones.body.add(mesh(piece, orange));
  // A full knot: two bunched lobes under a wrap of the cloth.
  for (const [x, y, z, sx, sy, sz] of [
    [-0.015, 0, 0, 0.13, 0.112, 0.098],
    [0.075, 0.032, -0.012, 0.085, 0.07, 0.078],
  ] as const) {
    const lobe = mesh(new THREE.SphereGeometry(1, 32, 16), orange);
    lobe.scale.set(sx, sy, sz);
    lobe.position.copy(sash.knot).add(new THREE.Vector3(x, y, z));
    lobe.rotation.z = -0.35;
    bones.body.add(lobe);
  }
  const wrap = mesh(new THREE.TorusGeometry(0.092, 0.044, 14, 32), orange);
  wrap.position.copy(sash.knot).add(new THREE.Vector3(0.006, 0, 0.02));
  wrap.rotation.set(0, 0.7, 0.45);
  bones.body.add(wrap);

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
          roughness: 0.46,
          clearcoat: 0.3,
          clearcoatRoughness: 0.3,
        }),
      ),
    );
    // The pants end in a flat band round the leg.
    const band = Array.from({ length: 40 }, (_, j): Stitch => {
      const a = (j / 40) * Math.PI * 2;
      const normal = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const at = normal.clone().multiplyScalar(0.246);
      at.x += side * LEG_X * 1.02;
      at.y = 0.65;
      at.z += 0.03;
      return { at, normal, wide: 0.066, thick: 0.03 };
    });
    hang(mesh(ribbon(band, true), cuffs));
  });
}
