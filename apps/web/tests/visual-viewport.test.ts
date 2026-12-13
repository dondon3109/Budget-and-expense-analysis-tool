// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";

import { trackVisualViewport } from "../src/lib/visualViewport";

class FakeVisualViewport extends EventTarget {
  offsetTop = 0;
  height = 844;
}

const style = document.documentElement.style;

afterEach(() => {
  style.removeProperty("--visual-viewport-top");
  style.removeProperty("--visual-viewport-height");
  Reflect.deleteProperty(window, "visualViewport");
});

function installViewport() {
  const viewport = new FakeVisualViewport();
  Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
  return viewport;
}

describe("trackVisualViewport", () => {
  it("publishes the visible area at start", () => {
    installViewport();
    trackVisualViewport();
    expect(style.getPropertyValue("--visual-viewport-top")).toBe("0px");
    expect(style.getPropertyValue("--visual-viewport-height")).toBe("844px");
  });

  it("follows the keyboard opening and the viewport panning", () => {
    const viewport = installViewport();
    trackVisualViewport();

    viewport.height = 508;
    viewport.dispatchEvent(new Event("resize"));
    expect(style.getPropertyValue("--visual-viewport-height")).toBe("508px");

    viewport.offsetTop = 120;
    viewport.dispatchEvent(new Event("scroll"));
    expect(style.getPropertyValue("--visual-viewport-top")).toBe("120px");
  });

  it("leaves the CSS fallbacks in place without the API", () => {
    Object.defineProperty(window, "visualViewport", { configurable: true, value: undefined });
    trackVisualViewport();
    expect(style.getPropertyValue("--visual-viewport-height")).toBe("");
  });
});
