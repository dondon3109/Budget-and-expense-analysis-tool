// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  CONSENT_POLICY_VERSION,
  CONSENT_STORAGE_KEY,
  createConsentRecord,
} from "@zoption/web-common/consent";
import { persistConsentRecord, readConsentRecord } from "@zoption/web-common/consent-storage";
import { resetConsentGateForTests } from "@zoption/web-common/consent-gate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  setupConsent,
  setupFilters,
  setupPricingToggles,
  setupPromoExpiry,
} from "../src/client/site";
import { CookieConsent } from "../src/components/consent/CookieConsent";
import { GuidesIndexPage } from "../src/views/guides/GuidesIndexPage";
import { PricingPage } from "../src/views/pricing/PricingPage";
import { TutorialsPage } from "../src/views/tutorials/TutorialsPage";

// jsdom has no modal dialog support; the browser's showModal/close only toggle `open`.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetConsentGateForTests();
});

describe("pricing toggles", () => {
  it("switches between personal and family plans", async () => {
    const user = userEvent.setup();
    const { container } = render(<PricingPage />);
    setupPricingToggles();

    await user.click(screen.getByRole("radio", { name: "Family" }));

    expect(container.querySelector("[data-active-scope]")).toHaveAttribute(
      "data-active-scope",
      "family",
    );
    expect(screen.getByRole("radio", { name: "Family" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Personal" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("switches the prices on show and the checked radio", async () => {
    const user = userEvent.setup();
    const { container } = render(<PricingPage />);
    setupPricingToggles();

    await user.click(screen.getByRole("radio", { name: /Annual billing/i }));

    expect(container.querySelector("[data-active-interval]")).toHaveAttribute(
      "data-active-interval",
      "year",
    );
    expect(screen.getByRole("radio", { name: /Annual billing/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: /Monthly billing/i })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });
});

describe("promo expiry", () => {
  it("hides promo markup a build still carries once the promo has ended", () => {
    render(
      <>
        <p data-promo-ends-at="2027-12-03T00:00:00+08:00">Promo</p>
        <p>Always</p>
      </>,
    );

    setupPromoExpiry(Date.parse("2027-12-02T23:59:00+08:00"));
    expect(screen.getByText("Promo")).toBeVisible();

    setupPromoExpiry(Date.parse("2027-12-03T00:00:00+08:00"));
    expect(screen.getByText("Promo")).not.toBeVisible();
    expect(screen.getByText("Always")).toBeVisible();
  });
});

describe("tutorial search", () => {
  it("narrows by text and category, shows the empty state, and resets", async () => {
    const user = userEvent.setup();
    render(<TutorialsPage />);
    setupFilters();
    const list = document.querySelector<HTMLElement>("[data-filter-items='tutorials']")!;
    const visibleCards = () => within(list).queryAllByRole("article");
    const total = visibleCards().length;

    await user.type(screen.getByRole("searchbox", { name: "Search tutorials" }), "receipt");
    expect(visibleCards().length).toBeGreaterThan(0);
    expect(visibleCards().length).toBeLessThan(total);

    await user.type(screen.getByRole("searchbox", { name: "Search tutorials" }), "zzzz");
    expect(visibleCards()).toHaveLength(0);
    expect(screen.getByRole("heading", { name: "No tutorials found" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(visibleCards()).toHaveLength(total);
    expect(screen.getByRole("searchbox", { name: "Search tutorials" })).toHaveValue("");
  });

  it("handles declarative WebMCP submissions for tutorials and guides", async () => {
    render(
      <>
        <TutorialsPage />
        <GuidesIndexPage />
      </>,
    );
    setupFilters();

    const tutorialsForm = document.querySelector<HTMLFormElement>(
      'form[toolname="filter-tutorials"]',
    )!;
    expect(tutorialsForm).toHaveAttribute("toolautosubmit", "");

    const queryInput = tutorialsForm.querySelector<HTMLInputElement>('input[name="query"]')!;
    queryInput.value = "MariBank";
    let tutorialResponse: Promise<unknown> | undefined;
    const tutorialEvent = Object.assign(new Event("submit", { bubbles: true, cancelable: true }), {
      agentInvoked: true,
      respondWith: (promise: Promise<unknown>) => {
        tutorialResponse = promise;
      },
    });
    tutorialsForm.dispatchEvent(tutorialEvent);

    await expect(tutorialResponse).resolves.toMatchObject({
      query: "MariBank",
      category: "all",
      matchCount: 1,
      matches: [
        expect.objectContaining({
          id: "bank-csv-imports",
          title: "Importing Bank Statements (PDF, CSV & Excel)",
        }),
      ],
    });

    const guidesForm = document.querySelector<HTMLFormElement>('form[toolname="filter-guides"]')!;
    expect(guidesForm).toHaveAttribute("toolautosubmit", "");
    const guideCategory = guidesForm.querySelector<HTMLInputElement>(
      'input[name="category"][value="subscriptions"]',
    )!;
    guideCategory.checked = true;
    let guideResponse: Promise<unknown> | undefined;
    const guideEvent = Object.assign(new Event("submit", { bubbles: true, cancelable: true }), {
      agentInvoked: true,
      respondWith: (promise: Promise<unknown>) => {
        guideResponse = promise;
      },
    });
    guidesForm.dispatchEvent(guideEvent);

    await expect(guideResponse).resolves.toMatchObject({
      category: "subscriptions",
      matchCount: 1,
      matches: [
        expect.objectContaining({
          href: "/guides/cancel-subscriptions-auto-debits-philippines",
        }),
      ],
    });
  });
});

describe("cookie consent", () => {
  it("shows the banner until a decision, then records it in the shared consent record", async () => {
    const user = userEvent.setup();
    render(<CookieConsent />);
    setupConsent();

    const banner = screen.getByRole("complementary", { name: "Choose what this browser may use" });
    expect(banner).toBeVisible();

    await user.click(within(banner).getByRole("button", { name: "Reject All" }));

    expect(banner).not.toBeVisible();
    expect(readConsentRecord()?.preferences).toEqual({ analytics: false, marketing: false });
    expect(readConsentRecord()?.source).toBe("reject_all");
  });

  it("saves custom preferences from the dialog", async () => {
    const user = userEvent.setup();
    render(<CookieConsent />);
    setupConsent();

    await user.click(screen.getByRole("button", { name: "Manage Preferences" }));
    await user.click(screen.getByRole("checkbox", { name: "Allow Analytics storage" }));
    await user.click(screen.getByRole("button", { name: "Save Preferences" }));

    expect(readConsentRecord()?.preferences).toEqual({ analytics: true, marketing: false });
    expect(readConsentRecord()?.source).toBe("custom");
    expect(document.querySelector("dialog")).not.toHaveAttribute("open");
  });

  it("hides the banner when the app records a decision while this tab is in the background", () => {
    render(<CookieConsent />);
    setupConsent();
    expect(document.querySelector("[data-consent-banner]")).toBeVisible();

    persistConsentRecord(createConsentRecord({ analytics: true, marketing: false }, "custom"));
    window.dispatchEvent(new Event("focus"));

    expect(document.querySelector("[data-consent-banner]")).not.toBeVisible();
  });

  it("keeps the banner hidden once this browser has decided", () => {
    localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        policyVersion: CONSENT_POLICY_VERSION,
        decidedAt: "2026-09-01T00:00:00.000Z",
        source: "accept_all",
        preferences: { analytics: true, marketing: true },
      }),
    );
    render(<CookieConsent />);
    setupConsent();

    expect(document.querySelector("[data-consent-banner]")).not.toBeVisible();
  });
});
