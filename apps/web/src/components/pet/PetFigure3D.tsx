import type { PetColor, PetHatchedStage, PetReaction, PetSpecies } from "@zoption/shared";
import { useEffect, useRef } from "react";

import { useReducedMotion } from "../../hooks/useReducedMotion";
import { mountPetScene, type PetScene } from "./pet3d/mountPetScene";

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
  const sceneRef = useRef<PetScene | null>(null);
  const frozen = useReducedMotion() || still;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scene = mountPetScene(canvas, { species, stage, color, still: frozen });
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
