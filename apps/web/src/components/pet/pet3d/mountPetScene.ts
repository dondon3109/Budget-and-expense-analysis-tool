import { tintPetHex, type PetColor, type PetHatchedStage, type PetSpecies } from "@zoption/shared";

import { mountPigScene as mountPandaScene, PANDA_BODY, PANDA_PATCH } from "./panda/pigScene";
import { mountPigScene, PIG_BODY, type PigScene } from "./pigScene";

export type { PigScene as PetScene };

/**
 * Draws a pig or panda at `stage` in its pet color into `canvas`: the one entry the web figure
 * (PetFigure3D) and the phone app's offline 3D page (embed/petEmbed.ts) both mount through, so
 * the two never drift apart. `still` renders one frame.
 */
export function mountPetScene(
  canvas: HTMLCanvasElement,
  {
    species,
    stage,
    color,
    still,
  }: { species: PetSpecies; stage: PetHatchedStage; color: PetColor | null; still: boolean },
): PigScene {
  const tint = color ?? "original";
  // PREVIEW: the pig and the panda were built on separate branches, so each keeps its own scene.
  if (species === "panda")
    return mountPandaScene(canvas, {
      species,
      body: tintPetHex(PANDA_BODY, tint),
      patch: tintPetHex(PANDA_PATCH, tint),
      still,
      stage,
    });
  return mountPigScene(canvas, { body: tintPetHex(PIG_BODY, tint), still, stage });
}
