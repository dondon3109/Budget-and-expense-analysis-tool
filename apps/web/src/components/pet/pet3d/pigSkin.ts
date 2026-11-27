import { smooth, type MeshNeighbors } from "./sdfMesh";

// The pig's skin: which bones each vertex of the meshed pig follows, and the joints a waving arm
// bends at. `pigShape` models and meshes the figure, then hands each vertex's distances to the
// parts here.

type Vec3 = readonly [number, number, number];

// A part per skinned bone (root has none). Their distances weight the skin and pick the colors.
export const BODY = 0;
export const HEAD = 1;
export const EAR_L = 2;
export const EAR_R = 3;
export const SNOUT = 4;
export const ARM_L = 5;
export const ARM_R = 6;
export const LEG_L = 7;
export const LEG_R = 8;
export const PARTS = 9;
// The forearm bones (left, right) after the part bones, so an arm can bend at the elbow.
const FOREARM = PARTS + 1;
// Where the elbow sits along the arm (0 at the shoulder, 1 at the wrist).
export const ELBOW_AT = 0.5;
// A waving arm bends at this many joints spread evenly over its elbow blend, each turning an even
// share, so it rolls into one round curve. The pieces between them follow the forearm bones.
const ELBOW_JOINTS = 4;
const BENDS = FOREARM + 2;
// How far round a waving arm's shoulder its skin blends (`blendShoulders`), fading out over the
// last `SHOULDER_FADE` of that; how far down the arm (0 at the shoulder, 1 at the wrist); and the
// passes it takes to settle. The reach takes in the head's underside above the shoulder, where a
// raised arm's top tucks in.
const SHOULDER_REACH = 0.5;
const SHOULDER_FADE = 0.15;
const SHOULDER_DOWN_ARM = 0.3;
const SHOULDER_PASSES = 200;

/** What the skin needs of an arm: its line from the shoulder (0) to the wrist (1). */
export interface SkinArm {
  shoulder: Vec3;
  elbow: Vec3;
  /** The point on the arm's line `t` along it. */
  at(t: number): Vec3;
  /** How far along the arm a point lies. */
  along(x: number, y: number, z: number): number;
}

/** Whether a tap waves the arms, and where the skin blends from the upper arm to the forearm. */
interface ArmBend {
  waves: boolean;
  elbowBlend: readonly [number, number];
}

/** A waving arm's bones from the shoulder out. */
const armBones = (side: number) => [
  ARM_L + side + 1,
  ...Array.from({ length: ELBOW_JOINTS - 1 }, (_, k) => BENDS + side * (ELBOW_JOINTS - 1) + k),
  FOREARM + side,
];

/** The joint the `j`th bone past a waving upper arm turns at. */
const joint = (arm: SkinArm, [from, to]: readonly [number, number], j: number) =>
  arm.at(ELBOW_AT + from + ((j - 0.5) * (to - from)) / ELBOW_JOINTS);

/** The rig's forearm bones and then, for a pig that waves, the bend bones; after the part bones. */
export function elbowBones(arms: readonly SkinArm[], { waves, elbowBlend }: ArmBend) {
  return [
    {
      name: "foreL",
      parent: 6,
      at: waves ? joint(arms[0]!, elbowBlend, ELBOW_JOINTS) : arms[0]!.elbow,
    },
    {
      name: "foreR",
      parent: 7,
      at: waves ? joint(arms[1]!, elbowBlend, ELBOW_JOINTS) : arms[1]!.elbow,
    },
    ...(waves ? [0, 1] : []).flatMap((side) =>
      Array.from({ length: ELBOW_JOINTS - 1 }, (_, k) => ({
        name: `bend${side ? "R" : "L"}${k + 1}`,
        parent: ARM_L + side + 1,
        at: joint(arms[side]!, elbowBlend, k + 1),
      })),
    ),
  ];
}

/**
 * The skin of a meshed pig with `count` vertices: `weigh` gives each vertex its bones, and then
 * for a pig that waves `blendShoulders` smooths the skin round its shoulders.
 */
export function pigSkin(count: number, arms: readonly SkinArm[], { waves, elbowBlend }: ArmBend) {
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  // The part each vertex lies on.
  const owner = new Uint8Array(count);
  const [blendFrom, blendTo] = elbowBlend;
  const sideBones = [armBones(0), armBones(1)];
  const isArm = (bone: number, side: number) => sideBones[side]!.includes(bone);

  /**
   * Skins vertex `v` at (`x`, `y`, `z`) from its distances `d` to the parts, `order` listing the
   * parts nearest first: the four nearest parts, fading out over a band so creases bend smoothly.
   * A waving arm swings far from the body, so a vertex next to it follows only the part it lies
   * on: a wide band there drags the belly up with the arm and leaves the arm's underside behind.
   * Its shoulder gets a smooth blend afterwards instead (`blendShoulders`).
   */
  function weigh(
    v: number,
    x: number,
    y: number,
    z: number,
    d: Float64Array,
    order: readonly number[],
    nearest: number,
  ) {
    const nearArm = [order[0], order[1]].some((part) => part === ARM_L || part === ARM_R);
    const band = waves && nearArm ? 0.025 : 0.12;
    // An arm's share splits between its upper arm and forearm across the elbow; the four
    // strongest bones are kept.
    const influences: Array<[number, number]> = [];
    for (let i = 0; i < 4; i += 1) {
      const part = order[i]!;
      const w = Math.max(0, 1 - (d[part]! - nearest) / band) ** 2;
      if (part !== ARM_L && part !== ARM_R) {
        influences.push([part + 1, w]);
        continue;
      }
      const side = part - ARM_L;
      const along = w === 0 ? 0 : arms[side]!.along(x, y, z) - ELBOW_AT;
      if (!waves) {
        const fore = w === 0 ? 0 : smooth(blendFrom, blendTo, along);
        influences.push([part + 1, w * (1 - fore)], [FOREARM + side, w * fore]);
        continue;
      }
      // Across the elbow blend the skin passes from piece to piece, half and half at each joint.
      const u = Math.min(Math.max((along - blendFrom) / (blendTo - blendFrom), 0), 1);
      const piece = Math.min(Math.floor(u * ELBOW_JOINTS), ELBOW_JOINTS - 1);
      const f = u * ELBOW_JOINTS - piece;
      const bones = sideBones[side]!;
      influences.push([bones[piece]!, w * (1 - f)], [bones[piece + 1]!, w * f]);
    }
    influences.sort((a, b) => b[1] - a[1]);
    let total = 0;
    for (let i = 0; i < 4; i += 1) {
      const [boneIndex, w] = influences[i]!;
      index[v * 4 + i] = boneIndex;
      weight[v * 4 + i] = w;
      total += w;
    }
    for (let i = 0; i < 4; i += 1) weight[v * 4 + i]! /= total;
    owner[v] = order[0]!;
  }

  /**
   * A waving arm's shoulder blend. Within `SHOULDER_REACH` of a shoulder, each vertex on the body,
   * the head, or the arm's top `SHOULDER_DOWN_ARM` takes the average of its neighbors' weights,
   * over and over, until its skin runs smoothly round the shoulder from all arm on the arm to body
   * and head beyond. The arm's own bones count as one there, so the blend spreads the arm's share
   * as a whole and keeps the vertex's own split of it down the arm. Blending the head's share too
   * keeps the neck seam whole: with the head's and the body's left as they were, the skin between
   * them still jumps from one to the other, and the arm's top folds it over as it tucks under the
   * head. As the arm lifts, the skin round it then stretches evenly instead of tearing into streaks
   * under it. The blend follows the surface, so it reaches the belly only through the shoulder:
   * below it the arm hangs clear of the body and nothing joins them. Over the reach's last
   * `SHOULDER_FADE` it fades back to each vertex's own weights, so the arm's share comes to rest
   * there instead of stopping on a slope, which tugged a crease on the chin's front as the arm rose.
   */
  function blendShoulders(positions: Float32Array, { start, list }: MeshNeighbors) {
    const sideOf = (v: number) => (positions[v * 3]! < 0 ? 0 : 1);
    const free: number[] = [];
    const fade: number[] = [];
    for (let v = 0; v < count; v += 1) {
      const side = sideOf(v);
      const [x, y, z] = [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!];
      const [sx, sy, sz] = arms[side]!.shoulder;
      const far = Math.hypot(x - sx, y - sy, z - sz);
      // A vertex in no triangle has no neighbors to average.
      if (far >= SHOULDER_REACH || start[v + 1] === start[v]) continue;
      // Lower down the arm, the body's share would creep along its inside to the elbow, which
      // then knots as it bends.
      const blends =
        owner[v] === BODY ||
        owner[v] === HEAD ||
        (owner[v] === ARM_L + side && arms[side]!.along(x, y, z) < SHOULDER_DOWN_ARM);
      if (!blends) continue;
      free.push(v);
      fade.push(Math.min(1, (SHOULDER_REACH - far) / SHOULDER_FADE));
    }

    // The blend reads only the vertices it moves and their neighbors, a row each, and only the
    // bones they start with can mix in it, a column each (the arm's bones as one, `ARM`).
    const ARM = BENDS + 2 * (ELBOW_JOINTS - 1);
    const boneOf = (v: number, i: number) =>
      isArm(index[v * 4 + i]!, sideOf(v)) ? ARM : index[v * 4 + i]!;
    const row = new Int32Array(count).fill(-1);
    const rows: number[] = [];
    const bones = new Set<number>();
    for (const v of free)
      for (const u of [v, ...list.subarray(start[v], start[v + 1])]) {
        if (row[u]! >= 0) continue;
        row[u] = rows.length;
        rows.push(u);
        for (let i = 0; i < 4; i += 1) if (weight[u * 4 + i]! > 0) bones.add(boneOf(u, i));
      }
    const columns = [...bones].sort((a, b) => a - b);
    const column = new Int32Array(ARM + 1).fill(-1);
    columns.forEach((bone, c) => (column[bone] = c));
    const k = columns.length;
    const shares = new Float32Array(rows.length * k);
    rows.forEach((v, r) => {
      for (let i = 0; i < 4; i += 1) {
        const c = column[boneOf(v, i)]!;
        if (c >= 0) shares[r * k + c]! += weight[v * 4 + i]!;
      }
    });
    // Each moving vertex's neighbors (`next`, from `around[j]` to `around[j + 1]`), as where
    // their weights sit in `shares`.
    const around = [0];
    const next: number[] = [];
    for (const v of free) {
      for (let n = start[v]!; n < start[v + 1]!; n += 1) next.push(row[list[n]!]! * k);
      around.push(next.length);
    }
    const before = shares.slice();
    for (let pass = 0; pass < SHOULDER_PASSES; pass += 1)
      for (let j = 0; j < free.length; j += 1) {
        const r = row[free[j]!]! * k;
        const [from, to] = [around[j]!, around[j + 1]!];
        for (let c = 0; c < k; c += 1) {
          let sum = 0;
          for (let n = from; n < to; n += 1) sum += shares[next[n]! + c]!;
          shares[r + c] = sum / (to - from);
        }
      }

    free.forEach((v, j) => {
      const side = sideOf(v);
      const r = row[v]! * k;
      // Over the reach's edge, back to the vertex's own weights.
      const share = (c: number) => before[r + c]! + (shares[r + c]! - before[r + c]!) * fade[j]!;
      const influences: Array<[number, number]> = [];
      columns.forEach((bone, c) => {
        if (bone !== ARM && share(c) > 0) influences.push([bone, share(c)]);
      });
      // The arm's share splits among its bones as the vertex's did, or goes to the upper arm.
      const arm = column[ARM]! >= 0 ? share(column[ARM]!) : 0;
      let had = 0;
      for (let i = 0; i < 4; i += 1) if (isArm(index[v * 4 + i]!, side)) had += weight[v * 4 + i]!;
      if (arm > 0 && had > 0) {
        for (let i = 0; i < 4; i += 1)
          if (isArm(index[v * 4 + i]!, side))
            influences.push([index[v * 4 + i]!, (arm * weight[v * 4 + i]!) / had]);
      } else if (arm > 0) influences.push([ARM_L + side + 1, arm]);
      influences.sort((a, b) => b[1] - a[1]);
      let total = 0;
      for (let i = 0; i < 4; i += 1) total += influences[i]?.[1] ?? 0;
      for (let i = 0; i < 4; i += 1) {
        const [bone, w] = influences[i] ?? [BODY + 1, 0];
        index[v * 4 + i] = bone;
        weight[v * 4 + i] = w / total;
      }
    });
  }

  return { index, weight, weigh, blendShoulders };
}
