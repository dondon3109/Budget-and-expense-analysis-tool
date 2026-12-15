import { petEmbedCommandSchema } from "@zoption/shared";

import {
  canShowPet3D,
  markPet3DUnavailable,
  parsePetEmbedEvent,
  petEmbedScript,
  resetPet3DForTests,
} from "./pet3d-bridge";

describe("pet3d bridge", () => {
  beforeEach(() => resetPet3DForTests());

  it("draws only a healthy pig or panda in 3D, until the phone reports no WebGL2", () => {
    expect(canShowPet3D("pig", "healthy")).toBe(true);
    expect(canShowPet3D("panda", "healthy")).toBe(true);
    expect(canShowPet3D("pig", "sick")).toBe(false);
    expect(canShowPet3D("panda", "fading")).toBe(false);
    markPet3DUnavailable();
    expect(canShowPet3D("pig", "healthy")).toBe(false);
  });

  it("hands the page a command as a string literal the page parses back", () => {
    const command = { type: "react", reaction: "combo" } as const;
    const script = petEmbedScript(command);
    let received: unknown;
    const window = { zoptionPet: (raw: unknown) => (received = raw) };
    // Runs the injected script as the page would.
    new Function("window", script)(window);
    expect(typeof received).toBe("string");
    expect(petEmbedCommandSchema.parse(JSON.parse(received as string))).toEqual(command);
  });

  it("accepts only well-formed page messages", () => {
    expect(parsePetEmbedEvent('{"type":"boot"}')).toEqual({ type: "boot" });
    expect(parsePetEmbedEvent('{"type":"ready","figure":"pig/adult/mint","ms":812}')).toEqual({
      type: "ready",
      figure: "pig/adult/mint",
      ms: 812,
    });
    expect(parsePetEmbedEvent('{"type":"failed","reason":"webgl"}')).toEqual({
      type: "failed",
      reason: "webgl",
    });
    for (const bad of [
      "",
      "{",
      "null",
      '"boot"',
      '{"type":"boot","x":1}',
      '{"type":"ready"}',
      '{"type":"failed","reason":"other"}',
      '{"type":"tap"}',
    ])
      expect(parsePetEmbedEvent(bad)).toBeNull();
  });

  it("rejects commands the page would not accept", () => {
    expect(
      petEmbedCommandSchema.safeParse({
        type: "show",
        species: "cat",
        stage: "baby",
        color: "pink",
        still: false,
      }).success,
    ).toBe(false);
    expect(petEmbedCommandSchema.safeParse({ type: "pause", paused: "yes" }).success).toBe(false);
  });
});
