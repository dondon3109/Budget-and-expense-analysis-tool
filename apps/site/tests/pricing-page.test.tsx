// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PricingPage } from "../src/views/pricing/PricingPage";

function renderPricingPage() {
  return render(<PricingPage />);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function at(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
}

describe("PricingPage", () => {
  it("renders the pricing hero, plan cards, and comparison table", () => {
    renderPricingPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /Clear, honest pricing\. Start for free, upgrade when ready\./i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByRole("heading", { level: 2, name: /Free Plan/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Zoption Budget" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Zoption Pro" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Family Pro" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /Detailed Plan Comparison/i }),
    ).toBeInTheDocument();
  });

  it("ships every interval and scope in the HTML with personal monthly on show", () => {
    const { container } = renderPricingPage();

    const root = container.querySelector("[data-active-interval]");
    expect(root).toHaveAttribute("data-active-interval", "month");
    expect(root).toHaveAttribute("data-active-scope", "personal");
    expect(screen.getByText("₱149")).toHaveAttribute("data-interval-only", "month");
    expect(screen.getByText("₱1,490")).toHaveAttribute("data-interval-only", "year");
    expect(screen.getByText("₱799")).toHaveAttribute("data-interval-only", "month");
    expect(screen.getByRole("region", { name: "Family plan options" })).toHaveAttribute(
      "data-scope-only",
      "family",
    );
    expect(screen.getByRole("radio", { name: /Monthly billing/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: /Annual billing/i })).toHaveAttribute(
      "data-interval-choice",
      "year",
    );
  });

  it("provides direct navigation and call-to-action links", () => {
    renderPricingPage();

    const signupLinks = screen.getAllByRole("link", {
      name: /Start free|Create free workspace|Start with Pro|Create your free workspace/i,
    });
    expect(signupLinks.length).toBeGreaterThan(0);
    expect(signupLinks[0]).toHaveAttribute("href", "https://app.zoption.site/signup");

    const apkLinks = screen.getAllByRole("link", {
      name: /Android app/i,
    });
    expect(apkLinks.length).toBeGreaterThan(0);
    expect(apkLinks[0]).toHaveAttribute("href", "/install");
  });

  it("displays breadcrumbs and customer support response time guidance", () => {
    renderPricingPage();

    expect(screen.getByRole("navigation", { name: /Breadcrumb/i })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: /What is your customer support response time\?/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/responds within 24 to 48 business hours.*typically under 24 hours/i),
    ).toBeInTheDocument();
  });

  it("leads with the weekly Budget launch promo while it runs", () => {
    at("2027-03-01T10:00:00+08:00");
    const { container } = renderPricingPage();

    const promo = screen.getByRole("region", { name: /Zoption Budget for ₱27 a week/ });
    expect(promo).toHaveAttribute("id", "weekly-promo");
    expect(promo).toHaveAttribute("data-promo-ends-at", "2027-12-03T00:00:00+08:00");
    expect(promo).toHaveTextContent("Was ₱35, now ₱27 a week");
    expect(promo).toHaveTextContent("Save 23%");
    expect(promo).toHaveTextContent("Offer ends Dec 3, 2027, Manila time");
    expect(promo.querySelector("s")).toHaveTextContent("₱35");
    expect(screen.getByRole("link", { name: /Get ₱27 a week/ })).toHaveAttribute(
      "href",
      "https://app.zoption.site/signup",
    );
    expect(
      screen.getByRole("link", { name: /Or weekly: Was ₱35, now ₱27 a week/ }),
    ).toHaveAttribute("href", "#weekly-promo");
    // The promo sits between the page heading and the plan cards.
    const heading = screen.getByRole("heading", { level: 1 });
    const cards = screen.getByRole("region", { name: "Personal plan options" });
    expect(heading.compareDocumentPosition(promo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(promo.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.textContent).toMatch(/subscribes before Dec 3, 2027 pays ₱27 a week/);
  });

  it("shows the weekly plan plainly at the regular price once the promo ends", () => {
    at("2027-12-03T00:00:00+08:00");
    renderPricingPage();

    expect(screen.queryByText(/Launch promo/i)).not.toBeInTheDocument();
    expect(screen.getByText("Or ₱35/week, billed weekly")).toBeInTheDocument();
    expect(
      screen.getByText(/Zoption Budget is also billed weekly at ₱35 a week\. Zoption Pro/),
    ).toBeInTheDocument();
  });
});
