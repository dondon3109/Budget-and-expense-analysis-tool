import { describe, expect, it } from "vitest";

import { sanitizeAnalyticsProperties, sanitizeAnalyticsUrl } from "../src/analytics/sanitize";

describe("sanitizeAnalyticsUrl", () => {
  it("keeps only the origin and path of an absolute URL", () => {
    expect(
      sanitizeAnalyticsUrl("https://zoption.site/guides/budget?utm_source=x&email=a@b.c#top"),
    ).toBe("https://zoption.site/guides/budget");
  });

  it("strips the query and fragment from a bare path", () => {
    expect(sanitizeAnalyticsUrl("/auth/callback?code=secret#state")).toBe("/auth/callback");
  });

  it("redacts the budget a shared budget link carries in its path", () => {
    expect(
      sanitizeAnalyticsUrl("https://app.zoption.site/shared/budget/zsb1.eyJyZW50IjoxfQ.a1b2?x=1"),
    ).toBe("https://app.zoption.site/shared/budget/[redacted]");
    expect(sanitizeAnalyticsUrl("/shared/budget/zsb1.eyJyZW50IjoxfQ.a1b2")).toBe(
      "/shared/budget/[redacted]",
    );
    expect(sanitizeAnalyticsUrl("https://app.zoption.site/app/budgets")).toBe(
      "https://app.zoption.site/app/budgets",
    );
  });
});

describe("sanitizeAnalyticsProperties", () => {
  it("reduces the URL properties posthog-js attaches and leaves the rest alone", () => {
    expect(
      sanitizeAnalyticsProperties({
        $current_url: "https://app.zoption.site/app?token=abc",
        $referrer: "https://chatgpt.com/c/123?q=budget",
        $pathname: "/update-password?code=xyz",
        plan: "pro",
      }),
    ).toEqual({
      $current_url: "https://app.zoption.site/app",
      $referrer: "https://chatgpt.com/c/123",
      $pathname: "/update-password",
      plan: "pro",
    });
  });

  it("redacts a shared budget path in every URL property, nested ones included", () => {
    const link = "https://app.zoption.site/shared/budget/zsb1.eyJyZW50IjoxfQ.a1b2";
    const sanitized = sanitizeAnalyticsProperties({
      $current_url: `${link}?ref=chat`,
      $pathname: "/shared/budget/zsb1.eyJyZW50IjoxfQ.a1b2",
      $referrer: link,
      $web_vitals_LCP_event: {
        name: "LCP",
        value: 1200,
        $current_url: `${link}#top`,
        attribution: { url: `${link}?q=1`, entries: [{ name: link }] },
      },
      $set_once: { $initial_current_url: link, $initial_pathname: "/shared/budget/zsb1.x.y" },
      plan: "pro",
    });

    expect(JSON.stringify(sanitized)).not.toContain("zsb1");
    expect(sanitized).toEqual({
      $current_url: "https://app.zoption.site/shared/budget/[redacted]",
      $pathname: "/shared/budget/[redacted]",
      $referrer: "https://app.zoption.site/shared/budget/[redacted]",
      $web_vitals_LCP_event: {
        name: "LCP",
        value: 1200,
        $current_url: "https://app.zoption.site/shared/budget/[redacted]",
        attribution: {
          url: "https://app.zoption.site/shared/budget/[redacted]",
          entries: [{ name: "https://app.zoption.site/shared/budget/[redacted]" }],
        },
      },
      $set_once: {
        $initial_current_url: "https://app.zoption.site/shared/budget/[redacted]",
        $initial_pathname: "/shared/budget/[redacted]",
      },
      plan: "pro",
    });
  });

  it("reduces nested URLs to origin and path and leaves other nested values alone", () => {
    expect(
      sanitizeAnalyticsProperties({
        $web_vitals_INP_event: {
          $current_url: "https://app.zoption.site/app/transactions?search=rent",
          value: 80,
          rating: "good",
        },
      }),
    ).toEqual({
      $web_vitals_INP_event: {
        $current_url: "https://app.zoption.site/app/transactions",
        value: 80,
        rating: "good",
      },
    });
  });

  it("reduces heatmap page keys to origin and path, merging their points", () => {
    const tap = { x: 1, y: 2, target_fixed: false, type: "click" };
    const move = { x: 3, y: 4, target_fixed: false, type: "mousemove" };
    expect(
      sanitizeAnalyticsProperties({
        $heatmap_data: {
          "https://app.zoption.site/app?month=2026-10": [tap],
          "https://app.zoption.site/app#top": [move],
        },
      }),
    ).toEqual({ $heatmap_data: { "https://app.zoption.site/app": [tap, move] } });
  });

  it("normalizes $host to a bare lowercase host", () => {
    expect(sanitizeAnalyticsProperties({ $host: "https://Zoption.Site:8443/path" })).toEqual({
      $host: "zoption.site:8443",
    });
    expect(sanitizeAnalyticsProperties({ $host: "zoption.site" })).toEqual({
      $host: "zoption.site",
    });
  });

  it("drops a $host that is not a host at all", () => {
    expect(sanitizeAnalyticsProperties({ $host: "not a host", plan: "free" })).toEqual({
      plan: "free",
    });
  });
});
