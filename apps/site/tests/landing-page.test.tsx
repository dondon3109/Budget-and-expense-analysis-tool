// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Assert against the committed fallback snapshot so refreshing it never
// breaks this test.
import type { PublicCustomerReview } from "@zoption/shared";

import { setupDrawer } from "../src/client/site";
import { BudgetPlannerCalculator } from "../src/components/landing/BudgetPlannerCalculator";
import { FastEntrySpotlight } from "../src/components/landing/FastEntrySpotlight";
import { FeatureModules } from "../src/components/landing/FeatureModules";
import { ReceiptPileScroll } from "../src/components/landing/ReceiptPileScroll";
import { SupportChat } from "../src/components/support/SupportChat";
import { LandingPage } from "../src/views/LandingPage";

beforeEach(() => {
  // No island on this page may reach the network while it renders.
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network down")));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The page as Astro composes it: the islands fill the slots, and the header script is wired. */
function renderLanding(reviews: readonly PublicCustomerReview[] = []) {
  const result = render(
    <>
      <LandingPage
        reviews={reviews}
        receiptPile={<ReceiptPileScroll />}
        fastEntry={<FastEntrySpotlight />}
        featureModules={<FeatureModules />}
        budgetPlanner={<BudgetPlannerCalculator />}
      />
      <SupportChat />
    </>,
  );
  setupDrawer();
  return result;
}

describe("landing page", () => {
  it("offers account creation and sign in without linking to a public dashboard", () => {
    const { container } = renderLanding();

    expect(screen.getByRole("link", { name: "Start free" })).toHaveAttribute(
      "href",
      "https://app.zoption.site/signup",
    );
    expect(screen.getAllByRole("link", { name: "Start for free" })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: /sign in/i }).length).toBeGreaterThan(0);
    expect(
      container.querySelector('a[href="https://app.zoption.site/signup"]'),
    ).toBeInTheDocument();
    expect(container.querySelector('a[href="https://app.zoption.site/login"]')).toBeInTheDocument();
    expect(container.querySelector('a[href="/demo"]')).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Choose theme/ })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Learn more" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Zoption at a glance" })).toBeInTheDocument();
    expect(screen.getByText(/no payment required\. free forever/i)).toBeInTheDocument();
    expect(screen.getByText("Can I use Zoption for free?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask Zoption support" })).toBeInTheDocument();
  });

  it("highlights the six modules including bills, savings, and the assistant", () => {
    renderLanding();

    const modules = screen.getByRole("region", {
      name: /everything that shapes your month/i,
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "Zoption makes your money clear",
    );
    expect(
      within(modules).getByRole("heading", { name: "Import from the files you already use." }),
    ).toBeInTheDocument();
    expect(
      within(modules).getByRole("heading", { name: "Set budgets that follow you." }),
    ).toBeInTheDocument();
    expect(
      within(modules).getByRole("heading", { name: "Name the bills that quietly repeat." }),
    ).toBeInTheDocument();
    expect(
      within(modules).getByRole("heading", { name: "Move money without surprises." }),
    ).toBeInTheDocument();
    expect(
      within(modules).getByRole("heading", { name: "Track savings interest automatically." }),
    ).toBeInTheDocument();
    expect(
      within(modules).getByRole("heading", { name: "Ask your numbers, not a chatbot." }),
    ).toBeInTheDocument();
    expect(within(modules).getAllByText(/bill tracking/i).length).toBeGreaterThan(0);
  });

  it("tells the receipt pile story with a described photo and a sign-up action", () => {
    renderLanding();

    const story = screen.getByRole("region", { name: "End the month-end money scramble." });
    expect(within(story).getByRole("img", { name: /stressed woman at her desk/i })).toHaveAttribute(
      "loading",
      "lazy",
    );
    expect(within(story).getByText(/Zoption sorts the pile\./)).toBeInTheDocument();
    expect(within(story).getByRole("link", { name: /clear the pile for free/i })).toHaveAttribute(
      "href",
      "https://app.zoption.site/signup",
    );
  });

  it("presents supported export formats without duplicate announcements", () => {
    renderLanding();

    const formatsSection = screen.getByRole("region", {
      name: /bring a bank or spreadsheet export/i,
    });
    const institutions = within(formatsSection).getByRole("list", {
      name: "Supported institutions",
    });
    expect(
      within(institutions)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["BPI", "BDO", "MariBank", "Bank of America", "JPMorgan / Chase"]);
    expect(
      within(formatsSection).getByText(
        "Bank names are shown to indicate supported export formats only. Zoption is not affiliated with or endorsed by these institutions.",
      ),
    ).toBeInTheDocument();

    const visualTrack = formatsSection.querySelector(".formats-track");
    expect(visualTrack).toHaveAttribute("aria-hidden", "true");
    expect(visualTrack?.querySelectorAll('[data-marquee-copy="duplicate"]')).toHaveLength(1);
    expect(within(formatsSection).getByRole("link", { name: "BDO guide" })).toHaveAttribute(
      "href",
      "/import/bdo-statement",
    );
    expect(
      within(formatsSection).getByRole("link", { name: "All import formats" }),
    ).toHaveAttribute("href", "/import");
  });

  it("labels the dashboard artwork as illustrative and explains the empty start", () => {
    renderLanding();

    const preview = screen.getByRole("img", {
      name: "Illustrative preview of the Zoption monthly dashboard",
    });

    expect(preview).toBeInTheDocument();
    expect(preview.querySelector(".preview-metric-income")).toBeInTheDocument();
    expect(preview.querySelector(".preview-metric-expense")).toBeInTheDocument();
    expect(preview.querySelectorAll(".chart-bars span")).toHaveLength(6);
    expect(
      screen.getByText(/workspace begins without transactions or budgets/i),
    ).toBeInTheDocument();
  });

  it("says the Android app is coming to Google Play, with no APK download", () => {
    renderLanding();

    const installation = screen.getByRole("region", { name: "Coming soon to Google Play." });
    expect(within(installation).getAllByText(/same account and workspace/i).length).toBeGreaterThan(
      0,
    );
    expect(within(installation).getByText(/offline-first entry/i)).toBeInTheDocument();
    expect(
      within(installation).getByRole("link", { name: "About the Android app" }),
    ).toHaveAttribute("href", "/install");
    expect(within(installation).queryByText(/APK/)).not.toBeInTheDocument();
  });

  it("shows customer-published reviews without manufacturing fallback testimonials", () => {
    renderLanding([
      {
        id: "review-1",
        displayName: "Don",
        rating: 5,
        review: "Zoption keeps my monthly spending clear without connecting to my bank.",
        featuredOrder: 1,
        updatedAt: "2026-08-12T00:00:00.000Z",
      },
    ]);
    const section = screen.getByRole("region", { name: "Clearer money, in their own words." });
    expect(within(section).getByText(/keeps my monthly spending clear/i)).toBeInTheDocument();
    expect(within(section).getByText("Don")).toBeInTheDocument();
    expect(within(section).getByLabelText("5 out of 5 stars")).toBeInTheDocument();
    expect(
      within(section).getByText(/explicitly consent to sharing; Zoption selects/i),
    ).toBeInTheDocument();
    expect(within(section).getByText(/does not rewrite their words with AI/i)).toBeInTheDocument();
  });

  it("toggles the responsive mobile navigation drawer and dismisses on selection or Escape", async () => {
    const { user } = await import("@testing-library/user-event").then((module) => ({
      user: module.default.setup(),
    }));

    renderLanding();

    const toggleButton = screen.getByRole("button", { name: "Open navigation menu" });
    expect(toggleButton).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument();

    await user.click(toggleButton);
    const drawer = screen.getByRole("dialog", { name: "Navigation menu" });
    expect(drawer).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close navigation menu" })).toBeInTheDocument();

    const mobileFeaturesLink = within(drawer).getByRole("link", { name: "Features" });
    expect(mobileFeaturesLink).toHaveAttribute("href", "#modules");

    // Dismiss on link click
    await user.click(mobileFeaturesLink);
    expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument();

    // Reopen and dismiss on Escape
    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    expect(screen.getByRole("dialog", { name: "Navigation menu" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument();
  });

  it("highlights voice entry, receipt scanning, PDF/Excel/CSV imports, and the AI assistant in the interactive spotlight", async () => {
    const { user } = await import("@testing-library/user-event").then((module) => ({
      user: module.default.setup(),
    }));

    renderLanding();

    const spotlight = screen.getByRole("region", {
      name: /skip manual typing\. talk, snap, or import\./i,
    });
    expect(spotlight).toBeInTheDocument();

    // All four panels stay in the static HTML for crawlers, with inactive panels hidden.
    const voicePanel = spotlight.querySelector("#spotlight-panel-voice");
    const receiptPanel = spotlight.querySelector("#spotlight-panel-receipt");
    const filesPanel = spotlight.querySelector("#spotlight-panel-files");
    const assistantPanel = spotlight.querySelector("#spotlight-panel-assistant");
    expect(voicePanel).not.toHaveAttribute("hidden");
    expect(receiptPanel).toHaveAttribute("hidden");
    expect(filesPanel).toHaveAttribute("hidden");
    expect(assistantPanel).toHaveAttribute("hidden");

    // Verify Voice Entry is active by default (Top Priority)
    expect(within(spotlight).getByRole("tab", { name: /voice entry/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(spotlight).getByText(/just talk to log your spending/i)).toBeInTheDocument();
    expect(within(spotlight).getByText(/live voice simulator/i)).toBeInTheDocument();

    // Switch to Scan Receipt (Top Priority)
    const receiptTab = within(spotlight).getByRole("tab", { name: /scan receipt/i });
    await user.click(receiptTab);
    expect(receiptTab).toHaveAttribute("aria-selected", "true");
    expect(receiptPanel).not.toHaveAttribute("hidden");
    expect(voicePanel).toHaveAttribute("hidden");
    expect(within(spotlight).getByText(/take a picture of any receipt/i)).toBeInTheDocument();
    expect(within(spotlight).getByText(/receipt scanner/i)).toBeInTheDocument();

    // Switch to PDF, CSV & Excel
    const filesTab = within(spotlight).getByRole("tab", { name: /pdf, csv & excel/i });
    await user.click(filesTab);
    expect(filesTab).toHaveAttribute("aria-selected", "true");
    expect(filesPanel).not.toHaveAttribute("hidden");
    expect(within(spotlight).getByText(/import pdf, csv, and excel files/i)).toBeInTheDocument();
    expect(within(spotlight).getByText(/multi-format dropzone/i)).toBeInTheDocument();

    // Switch to AI Assistant
    const aiTab = within(spotlight).getByRole("tab", { name: /ai assistant/i });
    await user.click(aiTab);
    expect(aiTab).toHaveAttribute("aria-selected", "true");
    expect(assistantPanel).not.toHaveAttribute("hidden");
    expect(
      within(spotlight).getByText(/ask your numbers, not a generic chatbot/i),
    ).toBeInTheDocument();
    expect(within(spotlight).getByText(/grounded ai assistant/i)).toBeInTheDocument();
  });

  it("keeps the illustrated dashboard decorative instead of focusable", () => {
    const { container } = renderLanding();

    const preview = screen.getByRole("img", {
      name: "Illustrative preview of the Zoption monthly dashboard",
    });
    const bars = preview.querySelectorAll(".chart-bars > span");
    expect(bars).toHaveLength(6);
    for (const bar of bars) {
      expect(bar).toHaveAttribute("aria-hidden", "true");
      expect(bar).not.toHaveAttribute("tabindex");
    }
    expect(container.querySelectorAll('[role="button"]')).toHaveLength(0);
  });

  it("renders each hero capability as its own non-wrapping pill", () => {
    const { container } = renderLanding();

    const pills = container.querySelectorAll(".hero-eyebrow-pills > li");
    expect(Array.from(pills).map((pill) => pill.textContent?.trim())).toEqual([
      "Voice Entry",
      "Scan Receipt",
      "AI Assistant · 100% Private",
    ]);
  });

  it("aligns the four trust-strip titles by reserving the badge slot", () => {
    const { container } = renderLanding();

    const items = container.querySelectorAll(".trust-pillars-strip .pillar-item");
    expect(items).toHaveLength(4);
    for (const item of items) {
      const slot = item.querySelector(".pillar-badge-slot");
      expect(slot).not.toBeNull();
      expect(slot?.nextElementSibling?.tagName).toBe("STRONG");
    }
    expect(container.querySelectorAll(".trust-pillars-strip .pillar-badge")).toHaveLength(2);
  });

  it("gives the comparison table header cells an explicit column scope", () => {
    const { container } = renderLanding();

    const headers = container.querySelectorAll(".comparison-table th");
    expect(headers.length).toBeGreaterThanOrEqual(3);
    for (const header of headers) {
      expect(header).toHaveAttribute("scope", "col");
    }
  });

  it("uses a valid content model for the landing FAQ list", () => {
    const { container } = renderLanding();

    expect(container.querySelector("dl.faq-list")).toBeNull();
    const items = container.querySelectorAll(".faq-list .faq-item");
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.querySelector("summary")).not.toBeNull();
      expect(item.querySelector("p.faq-answer")).not.toBeNull();
    }
  });
});

describe("LandingPage weekly promo", () => {
  it("points from a strip under the hero to the pricing promo while it runs", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-01T10:00:00+08:00"));
    renderLanding();

    const strip = screen.getByRole("complementary", { name: "Zoption Budget launch promo" });
    expect(strip).toHaveTextContent("Zoption Budget for ₱27 a week");
    expect(strip).toHaveTextContent("(was ₱35)");
    expect(strip).toHaveTextContent("Save 23%");
    expect(within(strip).getByRole("link", { name: /See the offer/ })).toHaveAttribute(
      "href",
      "/pricing#weekly-promo",
    );
  });

  it("drops the strip once the promo ends", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-12-03T00:00:00+08:00"));
    renderLanding();

    expect(
      screen.queryByRole("complementary", { name: "Zoption Budget launch promo" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Paid plans start at ₱35\/week or ₱149\/month/)).toBeInTheDocument();
  });
});
