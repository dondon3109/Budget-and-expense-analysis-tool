import {
  petEmbedEventSchema,
  type PetEmbedCommand,
  type PetEmbedEvent,
  type PetFigureHealth,
  type PetSpecies,
} from "@zoption/shared";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { Platform } from "react-native";

import pet3dPage from "../../../assets/pet3d/pet3d.html";

// The phone side of the offline 3D pet page (docs/pet.md): which pets draw in 3D, the page
// itself, and the messages that cross the WebView bridge.

// Set once the page reports that this phone cannot draw WebGL2, so no later pet tries again.
let webglMissing = false;
let page: Promise<string> | null = null;

/** Whether a pet draws as the live 3D figure, like the web's `hasFigure3D`. */
export function canShowPet3D(species: PetSpecies, health: PetFigureHealth): boolean {
  if (Platform.OS === "web" || webglMissing) return false;
  return (species === "pig" || species === "panda") && health === "healthy";
}

export function markPet3DUnavailable(): void {
  webglMissing = true;
}

/** The page's HTML, read once from the bundled asset and kept for the session. */
export function loadPet3DPage(): Promise<string> {
  page ??= (async () => {
    const asset = Asset.fromModule(pet3dPage);
    await asset.downloadAsync();
    if (!asset.localUri) throw new Error("The 3D pet page has no local copy.");
    return new File(asset.localUri).text();
  })().catch((error: unknown) => {
    page = null;
    throw error;
  });
  return page;
}

/**
 * The script that hands the page one command. The command travels as a JSON string literal, so
 * nothing in it runs as code; the page parses it with the shared schema and drops anything else.
 */
export function petEmbedScript(command: PetEmbedCommand): string {
  return `window.zoptionPet&&window.zoptionPet(${JSON.stringify(JSON.stringify(command))});true;`;
}

/** A message from the page, or null for anything malformed or unknown. */
export function parsePetEmbedEvent(data: string): PetEmbedEvent | null {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }
  const parsed = petEmbedEventSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Test seam: forgets the session's WebGL answer and the loaded page. */
export function resetPet3DForTests(): void {
  webglMissing = false;
  page = null;
}
