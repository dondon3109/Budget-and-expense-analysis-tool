import {
  tintPetHex,
  type PetColor,
  type PetHatchedStage,
  type PetReaction,
  type PetSpecies,
} from "@zoption/shared";
import { useEffect, useRef } from "react";

import { useReducedMotion } from "../../hooks/useReducedMotion";
import { mountPigScene as mountPandaScene, PANDA_BODY, PANDA_PATCH } from "./pet3d/panda/pigScene";
import { mountPigScene, PIG_BODY, type PigScene } from "./pet3d/pigScene";

/**
 * PROTOTYPE: the pig or the panda, at any stage, as a live 3D figure (three.js). Loaded lazily by PetModel, so three.js
 * only downloads for a pet that uses it. `still` (or reduced motion) renders one still frame. Each
 * new `tap` plays its reaction inside the scene, so the legs, ears, snout, and mouth follow through.
 */
export default function PetFigure3D({
  species,
  stage,
  color,
  size,
  still = false,
  tap,
  className,
}: {
  species: PetSpecies;
  stage: PetHatchedStage;
  color: PetColor | null;
  size: number;
  still?: boolean;
  tap?: { reaction: PetReaction; id: number } | null;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<PigScene | null>(null);
  const frozen = useReducedMotion() || still;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const tint = color ?? "original";
    // PREVIEW: the pig and the panda were built on separate branches, so each keeps its own scene.
    const scene =
      species === "panda"
        ? mountPandaScene(canvas, {
            species,
            body: tintPetHex(PANDA_BODY, tint),
            patch: tintPetHex(PANDA_PATCH, tint),
            still: frozen,
            stage,
          })
        : mountPigScene(canvas, { body: tintPetHex(PIG_BODY, tint), still: frozen, stage });
    sceneRef.current = scene;
    return () => {
      sceneRef.current = null;
      scene.dispose();
    };
  }, [color, frozen, species, stage]);

  useEffect(() => {
    if (tap) sceneRef.current?.react(tap.reaction);
  }, [tap]);

  return (
    <canvas
      ref={canvasRef}
      className={className ? `pet-figure-3d ${className}` : "pet-figure-3d"}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}
