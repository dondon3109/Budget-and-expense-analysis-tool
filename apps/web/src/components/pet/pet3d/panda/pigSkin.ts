import { smooth, type MeshNeighbors } from "./sdfMesh";

// The pig's skin: which bones each vertex of the meshed pig follows. `pigShape` models and meshes
// the figure, then hands each vertex's distances to the parts here.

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
// How far along a hinged arm's line, from its shoulder, its share of the skin ramps from none to
// all (`hingeShoulders`).
const HINGE = [-0.16, 0.5] as const;
// The half shoulder bones (left, right) after the forearms (`halveShoulders`).
const HALF = FOREARM + 2;
// Where the elbow sits along the arm (0 at the shoulder, 1 at the wrist).
export const ELBOW_AT = 0.5;
// How far round a waving arm's shoulder its skin blends (`blendShoulders`), fading out over the
// last `SHOULDER_FADE` of that; how far down the arm (0 at the shoulder, 1 at the wrist); and the
// passes it takes to settle. The reach takes in the head's underside above the shoulder, where a
// raised arm's top tucks in.
const SHOULDER_REACH = 0.7;
const SHOULDER_FADE = 0.15;
const SHOULDER_DOWN_ARM = 0.6;
const SHOULDER_PASSES = 200;

/** What the skin needs of an arm: its line from the shoulder (0) to the wrist (1). */
export interface SkinArm {
  shoulder: Vec3;
  /** How far along the arm a point lies. */
  along(x: number, y: number, z: number): number;
}

/** Whether a tap waves the arms, and where the skin blends from the upper arm to the forearm. */
interface ArmBend {
  waves: boolean;
  elbowBlend: readonly [number, number];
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
  const isArm = (bone: number, side: number) =>
    bone === ARM_L + side + 1 || bone === FOREARM + side;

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
      const fore = w === 0 ? 0 : smooth(blendFrom, blendTo, along);
      influences.push([part + 1, w * (1 - fore)], [FOREARM + side, w * fore]);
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
   * Each hand's hoof cap (where `hoof`, the hoof color, is above 0 on the arm) stays out of the
   * blend and follows its forearm alone wherever it is drawn as hoof (the shader's cut at 0.5): on a
   * short arm the cap's color reaches the blend's lowest vertices, and a share of the body or the
   * upper arm there lags behind the cap as the arm rises, nicking pink skin into its rim. Below the
   * cut, drawn as skin, the cap's fringe eases back to the arm's own split, since a sudden switch to
   * the forearm folds the skin at the fringe's edge.
   */
  function blendShoulders(
    positions: Float32Array,
    { start, list }: MeshNeighbors,
    hoof: Float32Array,
  ) {
    const sideOf = (v: number) => (positions[v * 3]! < 0 ? 0 : 1);
    const onHoof = (v: number) => hoof[v]! > 0 && owner[v] === ARM_L + sideOf(v);
    for (let v = 0; v < count; v += 1) {
      if (!onHoof(v)) continue;
      const hold = smooth(0, 0.5, hoof[v]!);
      // The forearm's slot, or the weakest bone's (the last, as `weigh` sorts them) if it has none.
      let slot = 3;
      for (let i = 0; i < 4; i += 1) if (index[v * 4 + i] === FOREARM + sideOf(v)) slot = i;
      index[v * 4 + slot] = FOREARM + sideOf(v);
      let kept = 0;
      for (let i = 0; i < 4; i += 1) {
        if (i === slot) continue;
        weight[v * 4 + i]! *= 1 - hold;
        kept += weight[v * 4 + i]!;
      }
      weight[v * 4 + slot] = 1 - kept;
    }
    const free: number[] = [];
    const fade: number[] = [];
    for (let v = 0; v < count; v += 1) {
      const side = sideOf(v);
      const [x, y, z] = [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!];
      const [sx, sy, sz] = arms[side]!.shoulder;
      const far = Math.hypot(x - sx, y - sy, z - sz);
      // A vertex in no triangle has no neighbors to average.
      if (far >= SHOULDER_REACH || start[v + 1] === start[v]) continue;
      // Lower down the arm, the body's share would creep along its inside onto the forearm, which
      // then knots as the elbow turns.
      const blends =
        owner[v] === BODY ||
        owner[v] === HEAD ||
        (owner[v] === ARM_L + side && !onHoof(v) && arms[side]!.along(x, y, z) < SHOULDER_DOWN_ARM);
      if (!blends) continue;
      free.push(v);
      fade.push(Math.min(1, (SHOULDER_REACH - far) / SHOULDER_FADE));
    }

    // The blend reads only the vertices it moves and their neighbors, a row each, and only the
    // bones they start with can mix in it, a column each (the arm's bones as one, `ARM`).
    const ARM = FOREARM + 2;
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

  /**
   * For a thick arm in one skin with its body, in place of `blendShoulders`: the arm's share of a
   * vertex ramps with how far along the arm's line (shoulder to `wrist`) it lies, times how much
   * it lies on the arm rather than the body beside it (`nearer`: how much nearer the arm is than
   * the body; blended wide at the shoulder, told sharply down the arm). So the shoulder bends like
   * a tube, stretching evenly, and the flank under the arm stays wholly with the body: no web.
   */
  function hingeShoulders(
    positions: Float32Array,
    wrists: readonly Vec3[],
    nearer: (side: number, x: number, y: number, z: number) => number,
  ) {
    const onArm = new Float32Array(count);
    for (let v = 0; v < count; v += 1) {
      const [x, y, z] = [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!];
      const side = x < 0 ? 0 : 1;
      const { shoulder } = arms[side]!;
      const axis = [0, 1, 2].map((i) => wrists[side]![i]! - shoulder[i]!);
      const length = Math.hypot(...axis);
      const out =
        ((x - shoulder[0]) * axis[0]! +
          (y - shoulder[1]) * axis[1]! +
          (z - shoulder[2]) * axis[2]!) /
        length;
      const wide = 0.2 - 0.14 * smooth(0.3, 0.6, out);
      onArm[v] = smooth(HINGE[0], HINGE[1], out) * smooth(-wide, wide, nearer(side, x, y, z));
    }
    for (let v = 0; v < count; v += 1) {
      const [x, y, z] = [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!];
      const side = x < 0 ? 0 : 1;
      const arm = onArm[v]!;
      const fore = smooth(blendFrom, blendTo, arms[side]!.along(x, y, z) - ELBOW_AT);
      const rest: Array<[number, number]> = [];
      for (let i = 0; i < 4; i += 1)
        if (!isArm(index[v * 4 + i]!, side) && weight[v * 4 + i]! > 0)
          rest.push([index[v * 4 + i]!, weight[v * 4 + i]!]);
      if (!rest.length) rest.push([BODY + 1, 1]);
      const held = rest.reduce((sum, [, w]) => sum + w, 0);
      const shares: Array<[number, number]> = rest.map(([bone, w]) => [
        bone,
        (w / held) * (1 - arm),
      ]);
      shares.push([ARM_L + side + 1, arm * (1 - fore)], [FOREARM + side, arm * fore]);
      shares.sort((a, b) => b[1] - a[1]);
      const total = shares.slice(0, 4).reduce((sum, [, w]) => sum + w, 0);
      for (let i = 0; i < 4; i += 1) {
        const [bone, w] = shares[i] ?? [BODY + 1, 0];
        index[v * 4 + i] = bone;
        weight[v * 4 + i] = w / total;
      }
    }
  }

  /**
   * For an arm that turns far in one skin with its body: hands what each vertex shares between the
   * upper arm and the rest to a half shoulder bone (bone `HALF + side`), which the scene turns
   * half as far as the arm. Blending two turns a right angle apart pulls the skin in toward the
   * joint, twisting it into a thin web; two steps of half that keep the underarm full.
   */
  function halveShoulders() {
    for (let v = 0; v < count; v += 1)
      for (let side = 0; side < 2; side += 1) {
        const slots: Array<[number, number]> = [];
        for (let i = 0; i < 4; i += 1) slots.push([index[v * 4 + i]!, weight[v * 4 + i]!]);
        let arm = 0;
        let rest = 0;
        for (const [bone, w] of slots)
          if (bone === ARM_L + side + 1) arm += w;
          else if (!isArm(bone, side)) rest += w;
        const half = Math.min(arm, rest);
        if (half <= 0) continue;
        const shared: Array<[number, number]> = slots.map(([bone, w]) => [
          bone,
          bone === ARM_L + side + 1
            ? (w * (arm - half)) / arm
            : isArm(bone, side)
              ? w
              : (w * (rest - half)) / rest,
        ]);
        shared.push([HALF + side, 2 * half]);
        shared.sort((a, b) => b[1] - a[1]);
        const total = shared.slice(0, 4).reduce((sum, [, w]) => sum + w, 0);
        for (let i = 0; i < 4; i += 1) {
          index[v * 4 + i] = shared[i]![0];
          weight[v * 4 + i] = shared[i]![1] / total;
        }
      }
  }

  return { index, weight, weigh, blendShoulders, hingeShoulders, halveShoulders };
}
