// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CookiePolicyPage } from "../src/views/legal/CookiePolicyPage";
import { PrivacyPolicyPage } from "../src/views/legal/PrivacyPolicyPage";
import { TermsOfServicePage } from "../src/views/legal/TermsOfServicePage";

function renderPage(page: React.ReactNode) {
  return render(page);
}

afterEach(cleanup);

describe("legal pages", () => {
  it("publishes product-specific Terms with unresolved business facts marked", () => {
    renderPage(<TermsOfServicePage />);

    expect(screen.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeInTheDocument();
    expect(screen.getByText("Last updated: December 14, 2026")).toBeInTheDocument();
    expect(
      screen.getByText(/Zoption Budget is also offered as a weekly subscription/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/promotional price shown at checkout/i)).toBeInTheDocument();
    expect(
      screen.getByText(/does not currently connect directly to your bank/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/filtered transaction CSV feature/i)).toBeInTheDocument();
    expect(screen.getByText(/separate, versioned consent/i)).toBeInTheDocument();
    expect(screen.getByText(/calculated from the transactions recorded/i)).toBeInTheDocument();
    expect(screen.getByText(/sanitized audit snapshots/i)).toBeInTheDocument();
    expect(screen.getByText(/monthly and annual PayPal subscriptions/i)).toBeInTheDocument();
    expect(screen.getByText(/Dodo Payments is the merchant of record/i)).toBeInTheDocument();
    expect(screen.getByText(/Free plan has no subscription charge/i)).toBeInTheDocument();
    expect(screen.getByText(/account returns to the Free plan/i)).toBeInTheDocument();
    expect(screen.getByText(/renew automatically/i)).toBeInTheDocument();
    expect(screen.getByText(/verified PayPal webhook notification/i)).toBeInTheDocument();
    expect(
      screen.getByText(/account deletion control in your account settings/i),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "support@zoption.site" })).toHaveLength(4);
  });

  it("describes actual processors, financial security, and user rights", () => {
    renderPage(<PrivacyPolicyPage />);

    expect(screen.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeInTheDocument();
    expect(screen.getByText("Last updated: December 14, 2026")).toBeInTheDocument();
    expect(screen.getByText(/Zoption does not sell user financial data/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Supabase/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Cloudflare/i).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Third-party AI model provider chosen by Zoption/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/DeepSeek/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/PostHog/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/PayPal/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Dodo Payments/i).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Resend also delivers the monthly spending report/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/It does not send transaction descriptions, notes/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/public storage link/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Full payment-card credentials/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/minimal verified-webhook event metadata/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        /plan tier, including Free, Zoption Budget, or Zoption Pro, and any family plan/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/only if you start checkout for or subscribe/i)).toBeInTheDocument();
    expect(screen.getByText(/transaction-derived balances/i)).toBeInTheDocument();
    expect(screen.getByText(/after separate AI entry consent: it/i)).toBeInTheDocument();
    expect(screen.getByText(/Signing out deletes that local database/i)).toBeInTheDocument();
    expect(screen.getAllByText(/sanitized audit/i).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/does not receive the question, prior chat, answer/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/current 12-month event-retention plan/i)).toBeInTheDocument();
    expect(screen.getByText(/not a complete account-data archive/i)).toBeInTheDocument();
    expect(screen.getByText(/includes an in-app account-deletion control/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        /linked to your Zoption\s+account: PostHog receives your account.s user ID and your email address/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/carry no financial detail and write nothing to your device/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/optional text you type \(up to 140 characters\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/goal events carry no financial detail/i)).toBeInTheDocument();
    expect(
      screen.getByText(/deleted with your account, and your goals and optional/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/full link address was included in analytics data sent to PostHog/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/the totals across them/i)).toBeInTheDocument();
    expect(
      screen.getByText(/saved on their analytics profile as the first page/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/a link made with No expiration keeps opening/i)).toBeInTheDocument();
    expect(
      screen.getByText(/We are deleting PostHog data that contains these links/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Except as described in section 5, the events carry no financial detail/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Except as described in section 5, no financial records/i),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "support@zoption.site" })).toHaveLength(8);
  });

  it("states optional categories are inactive and exposes Cookie Settings", () => {
    renderPage(<CookiePolicyPage />);

    expect(screen.getByRole("heading", { level: 1, name: "Cookie Policy" })).toBeInTheDocument();
    expect(
      screen.getByText(/PostHog for privacy-preserving, cookieless aggregate usage/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/records conversion steps and feature use/i)).toBeInTheDocument();
    expect(screen.getByText(/writes nothing to your device/i)).toBeInTheDocument();
    expect(screen.getByText(/goal events stay in Zoption's own database/i)).toBeInTheDocument();
    expect(screen.getByText(/No marketing provider is currently enabled/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Cookie Settings" })).toBeInTheDocument();
    expect(
      screen.getByText(/assistant and AI entry each have a separate, versioned consent flow/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/cookieless, memory-only mode/i).length).toBeGreaterThan(0);
  });

  it("uses one shared legal footer on legal surfaces", () => {
    renderPage(<PrivacyPolicyPage />);

    const footerNavigation = screen.getByRole("navigation", { name: "Legal and privacy" });
    expect(footerNavigation).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Terms of Service" })).toHaveAttribute(
      "href",
      "/terms-of-service",
    );
    expect(screen.getByRole("button", { name: "Cookie Settings" })).toBeInTheDocument();
  });

  it("renders the shared public header instead of a per-page back link", () => {
    renderPage(<PrivacyPolicyPage />);

    const header = screen.getByRole("navigation", { name: "Learn more" });
    expect(within(header).getByRole("link", { name: "Guides" })).toHaveAttribute("href", "/guides");
    expect(screen.getByRole("button", { name: "Open navigation menu" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Back to Zoption/i })).not.toBeInTheDocument();
  });

  it("renders breadcrumbs navigation on legal pages", () => {
    renderPage(<PrivacyPolicyPage />);

    const breadcrumbNav = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(breadcrumbNav).toBeInTheDocument();
    expect(within(breadcrumbNav).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(within(breadcrumbNav).getByText("Privacy Policy")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});
