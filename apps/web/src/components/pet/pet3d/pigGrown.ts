import * as THREE from "three";

import type { PandaModel } from "./panda/pandaShape";
import type { PigMesh } from "./panda/pigShape";
import { pigColors, pigPalette, type Palette } from "./panda/pigMaterial";
import { grownArms } from "./pigGrownArm";
import { EYE, grownPigFace } from "./pigGrownFace";
import {
  ear,
  ELBOW,
  fromHead,
  HEAD_ORIGIN,
  toHead,
  WRIST,
  LIP,
  NAVEL_Y,
  NECK_PIVOT,
  nostril,
  SHOULDER,
  skull,
  SNOUT,
  snout,
  torso,
  type Field,
} from "./pigGrownShape";
import { HIP, wearClothes } from "./pigGrownWear";
import { meshNeighbors, meshSdf, mirror, relaxMesh, smax, smin, smooth } from "./sdfMesh";

// The grown pig (Adult): a tall, upright pig in an open vest, sash, and pants. Its head and body
// are one skin meshed here from pigGrownShape.ts and skinned to the grown panda's rig, so it runs
// in the panda's scene; its arms, clothes, and face are dressed onto that rig. The Legend is the
// same figure with its hat and sash (pigOutfit.ts).

/** How wide the head's blend into the neck is. */
export const NECK = 0.09;

const ears = [ear(-1), ear(1)];

/** The head with its ears and snout, apart from the body. */
const headParts: Field = (x, y, z) =>
  Math.min(skull(x, y, z), snout(x, y, z), ears[x < 0 ? 0 : 1]!.distance(x, y, z));

/** The whole skin. */
const figure: Field = (x, y, z) => {
  let d = smin(torso(x, y, z), skull(x, y, z), NECK);
  d = smin(d, ears[x < 0 ? 0 : 1]!.distance(x, y, z), 0.07);
  if (z > 0.15) d = smax(smin(d, snout(x, y, z), 0.04), -nostril(x, y, z), 0.022);
  return d;
};

/** How much the surface at `p`, facing `n`, is shut in by what is around it (0 open, 1 deep). */
function occlusion(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
  let shut = 0;
  for (const [h, weight] of [
    [0.04, 0.45],
    [0.1, 0.33],
    [0.19, 0.22],
  ] as const)
    shut += (weight * Math.max(h - figure(x + nx * h, y + ny * h, z + nz * h), 0)) / h;
  return shut;
}

let cached: PigMesh | null = null;

function mesh(): PigMesh {
  if (cached) return cached;
  const skin = meshSdf(figure, [-1.3, 1.24, -0.86], [1.3, 4.0, 1.2], 0.025);
  const count = skin.positions.length / 3;
  const neighbors = meshNeighbors(skin.indices, count);
  relaxMesh(skin, neighbors, 3, 2);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const regions = new Float32Array(count * 3);
  const creases = new Float32Array(count * 3);
  for (let v = 0; v < count; v += 1) {
    const [x, y, z] = skin.positions.subarray(v * 3, v * 3 + 3) as unknown as [
      number,
      number,
      number,
    ];
    const side = x < 0 ? 0 : 1;
    const flap = ears[side]!;
    const inSnout =
      z > 0.2
        ? smooth(-0.012, 0.012, Math.min(skull(x, y, z), torso(x, y, z)) - snout(x, y, z))
        : 0;

    const head = smooth(-0.12, 0.12, torso(x, y, z) - headParts(x, y, z)) * smooth(2.95, 3.15, y);
    const [rx, ry, rz] = flap.root;
    // Only skin on the ear itself: far from it, its field is only a rough bound.
    const toEar = flap.distance(x, y, z);
    const onEar =
      smooth(0.07, 0.03, toEar) *
      smooth(0.05, 0, toEar - headParts(x, y, z)) *
      smooth(0.1, 0.3, Math.hypot(x - rx, y - ry, z - rz));
    const onSnout = inSnout * (1 - onEar);
    const onHead = Math.max(head - onEar - onSnout, 0);
    skinIndex.set([1, 2, 3 + side, 5], v * 4);
    skinWeight.set([Math.max(1 - onEar - onSnout - onHead, 0), onHead, onEar, onSnout], v * 4);

    const [hx, hy, hz] = toHead([x, y, z]);
    const inNostril = smooth(0.026, 0, Math.abs(nostril(x, y, z))) * inSnout;
    const cheek = Math.min(Math.hypot(Math.abs(hx) - 0.37, hy - 3.37) / 0.17, 1);
    const blush = z > 0.2 ? (1 - cheek * cheek) ** 2 * 0.38 * (1 - inSnout) : 0;
    const navel = z > 0.6 ? smooth(0.06, 0.02, Math.hypot(x, (y - NAVEL_Y) * 0.8)) * 0.45 : 0;
    const lip = smooth(0.02, 0.002, LIP(hx, hy, hz)) * 0.8;
    const rosy = Math.max(blush, navel, lip, flap.inner(x, y, z));
    regions.set([inSnout * 0.95, inNostril, rosy], v * 3);

    const [nx, ny, nz] = skin.normals.subarray(v * 3, v * 3 + 3) as unknown as [
      number,
      number,
      number,
    ];
    // Soft shadows that shape the body: under each side of the chest, under the second chin, and
    // where the belly turns under toward the sash.
    const under =
      z > 0.25
        ? smooth(0.11, 0, Math.abs(y - 2.66 - 1.1 * (Math.abs(x) - 0.3) ** 2)) *
          smooth(0.02, 0.16, Math.abs(x)) *
          smooth(0.62, 0.34, Math.abs(x)) *
          0.55
        : 0;
    const neck =
      z > 0.1
        ? smooth(0.1, 0, Math.abs(y - 3.0 - 0.45 * x * x)) * smooth(0.5, 0.25, Math.abs(x))
        : 0;
    const belly = smooth(2.12, 1.78, y) * smooth(0.25, 0.7, z) * 0.45;
    // The flank between the vest and the sash lies in both their shade.
    const flank = smooth(2.1, 1.84, y) * smooth(0.6, 0.78, Math.abs(x)) * 0.85;
    // Shaded through the crease channel: a soft warm shadow where the light cannot reach.
    const shade = smooth(0.04, 0.7, occlusion(x, y, z, nx, ny, nz));
    creases.set([-1e-4, 0, Math.max(shade, under, neck * 0.75, belly, flank)], v * 3);
  }
  cached = {
    ...skin,
    skinIndex,
    skinWeight,
    regions,
    hoofs: new Float32Array(count * 3),
    creases,
  };
  return cached;
}

/** The point on the skin straight in front of (`x`, `y`) and its normal there. */
function onSurface(x: number, y: number) {
  let z = 2;
  for (let i = 0; i < 200; i += 1) {
    const d = figure(x, y, z);
    if (d < 0.0005) break;
    z -= Math.max(d, 0.001);
  }
  const h = 0.002;
  const n = new THREE.Vector3(
    figure(x + h, y, z) - figure(x - h, y, z),
    figure(x, y + h, z) - figure(x, y - h, z),
    figure(x, y, z + h) - figure(x, y, z - h),
  ).normalize();
  return { point: [x, y, z] as const, normal: n.toArray() };
}

/** The pig's skin palette, its snout and ears a warmer rose than the young pigs'. */
export function grownPigPalette(body: string): Palette {
  const toward = (from: string, to: string, share: number) =>
    `#${new THREE.Color(from).lerp(new THREE.Color(to), share).getHexString()}`;
  // Warmer than the young pigs, with less of its own color added back, so its forms read.
  const warm = toward(body, "#DB9470", 0.38);
  const base = pigPalette(warm);
  return {
    ...base,
    snout: toward(warm, "#CF5148", 0.55),
    blush: toward(warm, "#D0564E", 0.8),
    crease: [0.56, 0.32, 0.27],
    scatter: [base.scatter[0] * 0.6, base.scatter[1] * 0.6],
    depth: 0.1,
    fur: 0.05,
  };
}

const face = {
  eye: EYE,
  smile: { y: 3.176, halfWidth: 0.1 },
  blush: { x: 0.37, y: 3.37, radius: 0.17 },
  scale: 0.8,
  grown: true,
};

/** The grown pig on its rig, with what dresses it once the scene has built the skin. */
export interface GrownPigModel extends PandaModel {
  /**
   * Puts its arms and clothes on the rig and returns the wave: `fold` 0 hanging to 1 raised, the
   * upper arm's sway `wag`, and the forearm's swing `follow`.
   */
  wear(
    rig: {
      root: THREE.Object3D;
      head: THREE.Object3D;
      body: THREE.Object3D;
      arms: THREE.Object3D[];
      legs: THREE.Object3D[];
    },
    skin: THREE.SkinnedMesh,
    palette: Palette,
  ): (fold: number, wag: number, follow: number) => void;
  features(head: THREE.Object3D, headAt: THREE.Vector3): ReturnType<typeof grownPigFace>;
}

const shoulders = [mirror(-1, SHOULDER), SHOULDER] as const;
const hips = [mirror(-1, HIP), HIP] as const;
const earRoots = [ears[0]!.root, ears[1]!.root] as const;
const wrists = [mirror(-1, WRIST), WRIST];

const model: GrownPigModel = {
  bones: [
    { name: "root", parent: -1, at: [0, 0, 0] },
    { name: "body", parent: 0, at: [0, 0, 0] },
    { name: "head", parent: 0, at: NECK_PIVOT },
    { name: "earL", parent: 2, at: earRoots[0] },
    { name: "earR", parent: 2, at: earRoots[1] },
    { name: "snout", parent: 2, at: fromHead([0, SNOUT.y, SNOUT.z]) },
    { name: "armL", parent: 0, at: shoulders[0] },
    { name: "armR", parent: 0, at: shoulders[1] },
    { name: "legL", parent: 0, at: hips[0] },
    { name: "legR", parent: 0, at: hips[1] },
    { name: "foreL", parent: 6, at: mirror(-1, ELBOW) },
    { name: "foreR", parent: 7, at: ELBOW },
  ],
  face,
  waves: true,
  oneHand: true,
  // A tall body breathes forward, so its shoulders never pull away from the head.
  breath: [0.004, 0.004, 0.02],
  headBob: 0.004,
  straightPose: { lift: 0, curl: 0, reach: 0, twist: 0, bodyLean: 0.02 },
  hands: wrists.map((wrist) => ({ wrist, front: [0, 0, 1], palm: [0, 0, 1] })),
  view: 1.28,
  frameUp: 0.3,
  floor: 0,
  shadow: [3, 1.7, 0.15],
  outfit: false,
  grown: true,
  torso,
  skull,
  limb: null,
  shoulders,
  staff: null,
  nose: null,
  claws: [],
  mesh,
  onSurface,
  wear({ root, head, body, arms, legs }, skin, palette) {
    const color = new THREE.Color().fromArray(pigColors(new Float32Array(3), palette));
    const ride = wearClothes({ root, head, body, legs }, skin, color);
    const { pose, trail } = grownArms(arms, skin.material as THREE.Material, color);
    return (fold, wag, follow) => {
      pose(fold, wag, follow);
      ride(trail, fold);
    };
  },
  features: (head) => {
    // The face is modeled in head space: the surface there, under a group that draws it in size.
    const inHeadSpace = (x: number, y: number) => {
      const [fx, fy] = fromHead([x, y, 0]);
      const { point, normal } = onSurface(fx, fy);
      return { point: toHead(point), normal };
    };
    return grownPigFace({ face, onSurface: inHeadSpace }, head, new THREE.Vector3(...HEAD_ORIGIN));
  },
};

/**
 * The grown pig. The Legend is the same figure with its hat and sash (pigOutfit.ts), framed from
 * further back for the top hat.
 */
export function grownPigModel(stage: "adult" | "legend"): GrownPigModel {
  return stage === "legend" ? { ...model, outfit: true, view: 1.2 } : model;
}
