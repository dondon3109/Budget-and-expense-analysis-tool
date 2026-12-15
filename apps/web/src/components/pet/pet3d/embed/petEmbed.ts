import {
  petEmbedCommandSchema,
  petEmbedFigure,
  type PetEmbedCommand,
  type PetEmbedEvent,
} from "@zoption/shared";

import { canDraw3D } from "../canDraw3D";
import { mountPetScene, type PetScene } from "../mountPetScene";

/**
 * The phone app's offline 3D pet page: the web's own scene in a WebView, built into one
 * self-contained HTML file (`pnpm --filter @zoption/web build:pet-embed`, docs/pet.md). The app
 * drives it through `window.zoptionPet` and hears back through `ReactNativeWebView.postMessage`;
 * both directions are parsed with the shared `petEmbed*Schema`, and anything else is ignored.
 */

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(message: string): void };
  }
}

function post(event: PetEmbedEvent) {
  window.ReactNativeWebView?.postMessage(JSON.stringify(event));
}

// Pausing holds the scene's frames: three.js asks `window.requestAnimationFrame` for each one at
// call time, so frames requested while paused wait here and resume where they left off.
const nativeFrame = window.requestAnimationFrame.bind(window);
let paused = false;
const held: FrameRequestCallback[] = [];
window.requestAnimationFrame = (callback) => {
  if (!paused) return nativeFrame(callback);
  held.push(callback);
  return 0;
};

const canvas = document.getElementById("pet") as HTMLCanvasElement;
let scene: PetScene | null = null;
let shown = "";
let failed = false;

function fail(reason: "webgl" | "context-lost" | "error") {
  if (failed) return;
  failed = true;
  scene?.dispose();
  scene = null;
  post({ type: "failed", reason });
}

function show(command: Extract<PetEmbedCommand, { type: "show" }>) {
  const key = `${command.species}|${command.stage}|${command.color}|${command.still}`;
  if (failed || key === shown) return;
  scene?.dispose();
  scene = null;
  try {
    scene = mountPetScene(canvas, command);
  } catch {
    fail("error");
    return;
  }
  shown = key;
  // Every new figure reports its first frame, naming the figure, so the app shows the right one:
  // building one takes seconds, and the app keeps its flat figure up meanwhile. Queued after the
  // scene's own first frame, so it fires once that frame is drawn.
  const figure = petEmbedFigure(command);
  window.requestAnimationFrame(() => {
    if (failed || shown !== key) return;
    post({ type: "ready", figure, ms: Math.round(performance.now()) });
  });
}

function receive(raw: unknown) {
  if (typeof raw !== "string") return;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return;
  }
  const parsed = petEmbedCommandSchema.safeParse(data);
  if (!parsed.success) return;
  const command = parsed.data;
  if (command.type === "show") show(command);
  else if (command.type === "react") scene?.react(command.reaction);
  else {
    paused = command.paused;
    if (!paused) for (const callback of held.splice(0)) nativeFrame(callback);
  }
}

Object.defineProperty(window, "zoptionPet", { value: receive, writable: false });
canvas.addEventListener("webglcontextlost", () => fail("context-lost"));
window.addEventListener("error", () => fail("error"));
window.addEventListener("unhandledrejection", () => fail("error"));

if (canDraw3D()) post({ type: "boot" });
else fail("webgl");
