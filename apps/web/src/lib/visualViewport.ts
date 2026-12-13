/**
 * Publishes the visible part of the screen as `--visual-viewport-top` and
 * `--visual-viewport-height` on the root element, so bottom sheets can sit above the on-screen
 * keyboard. iOS Safari, and the home-screen app most of all, never shrinks the layout viewport
 * (nor `vh` or `dvh`) for the keyboard: a sheet pinned to the bottom of a fixed overlay stays
 * under the keyboard, with its fields hidden. Only the visual viewport reports the keyboard.
 * Browsers without the API keep the CSS fallbacks.
 */
export function trackVisualViewport(): void {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const style = document.documentElement.style;
  const publish = () => {
    style.setProperty("--visual-viewport-top", `${viewport.offsetTop}px`);
    style.setProperty("--visual-viewport-height", `${viewport.height}px`);
  };
  publish();
  viewport.addEventListener("resize", publish, { passive: true });
  viewport.addEventListener("scroll", publish, { passive: true });
}
