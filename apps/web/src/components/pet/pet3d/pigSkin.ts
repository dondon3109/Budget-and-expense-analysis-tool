import { smooth } from "./sdfMesh";

// The pig's skin: which bones each vertex of the meshed pig follows. `pigShape` models and meshes
// the figure, then hands each vertex's distances to the parts here.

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

/** What the skin needs of an arm: its line from the shoulder (0) to the wrist (1). */
export interface SkinArm {
  /** How far along the arm a point lies. */
  along(x: number, y: number, z: number): number;
}

/**
 * The skin of a meshed pig with `count` vertices: `weigh` gives each vertex its bones. An arm's
 * share splits between its upper arm and forearm across the elbow, from `elbowBlend[0]` to
 * `elbowBlend[1]` of the arm's length past it (negative is before it).
 */
export function pigSkin(
  count: number,
  arms: readonly SkinArm[],
  elbowBlend: readonly [number, number],
) {
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  const [blendFrom, blendTo] = elbowBlend;

  /**
   * Skins vertex `v` at (`x`, `y`, `z`) from its distances `d` to the parts, `order` listing the
   * parts nearest first: the four nearest parts, fading out over a band so creases bend smoothly.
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
    const band = 0.12;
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
  }

  return { index, weight, weigh };
}
