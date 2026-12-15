// The message bridge between the phone app and its offline 3D pet page (a WebView running the
// web's three.js scene). Both sides parse every message with these schemas and drop anything else,
// so a malformed or foreign message never reaches the scene or the app.

import { z } from "zod";

import { petColors, petSpecies } from "../pet";

const petHatchedStages = ["baby", "juvenile", "adult", "legend"] as const;
const petReactions = ["happy", "combo", "sick", "fading"] as const;

/** App to page: the whole figure to show. The page remounts its scene only when it changes. */
const petEmbedShowSchema = z
  .object({
    type: z.literal("show"),
    species: z.enum(petSpecies),
    stage: z.enum(petHatchedStages),
    color: z.enum(petColors),
    /** One still frame (reduced motion, or a figure that does not move such as the pop-up's). */
    still: z.boolean(),
  })
  .strict();

/** App to page: play one tap's reaction inside the scene. */
const petEmbedReactSchema = z
  .object({ type: z.literal("react"), reaction: z.enum(petReactions) })
  .strict();

/** App to page: stop drawing frames while the screen is hidden or the app is in the background. */
const petEmbedPauseSchema = z.object({ type: z.literal("pause"), paused: z.boolean() }).strict();

export const petEmbedCommandSchema = z.discriminatedUnion("type", [
  petEmbedShowSchema,
  petEmbedReactSchema,
  petEmbedPauseSchema,
]);
export type PetEmbedCommand = z.infer<typeof petEmbedCommandSchema>;

/** Names the figure a `show` asks for (not its stillness), which `ready` echoes back. */
export function petEmbedFigure(
  figure: Pick<z.infer<typeof petEmbedShowSchema>, "species" | "stage" | "color">,
): string {
  return `${figure.species}/${figure.stage}/${figure.color}`;
}

/**
 * Page to app: `boot` once its script runs (send `show` then), `ready` once each new figure's
 * first frame is drawn (`figure` from `petEmbedFigure`, `ms` since the page started), `failed` when it cannot draw (no WebGL2, a lost
 * context, or an error), after which the app keeps the flat figure.
 */
export const petEmbedEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("boot") }).strict(),
  z
    .object({
      type: z.literal("ready"),
      figure: z.string().max(64),
      ms: z.number().nonnegative().max(600_000),
    })
    .strict(),
  z
    .object({ type: z.literal("failed"), reason: z.enum(["webgl", "context-lost", "error"]) })
    .strict(),
]);
export type PetEmbedEvent = z.infer<typeof petEmbedEventSchema>;
