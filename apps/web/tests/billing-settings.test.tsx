// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import type { User } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  BillingCheckoutReconciliation,
  BillingSubscriptionStatus,
  BillingSummary,
} from "@zoption/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  addSponsoredProSeat: vi.fn(),
  cancelBillingSubscription: vi.fn(),
  getBillingProviderConfig: vi.fn(),
  getBillingSummary: vi.fn(),
  getSponsoredProSeats: vi.fn(),
  inviteSponsoredProRecipient: vi.fn(),
  isApiRequestError: vi.fn(),
  replaceSponsoredProSeat: vi.fn(),
  reconcileBillingCheckout: vi.fn(),
  resendSponsoredProInvitation: vi.fn(),
  revokeSponsoredProSeat: vi.fn(),
  startBillingCheckout: vi.fn(),
}));

vi.mock("../src/lib/api", () => apiMocks);
vi.mock("@paypal/react-paypal-js/sdk-v6", () => ({
  INSTANCE_LOADING_STATE: {
    PENDING: "pending",
    RESOLVED: "resolved",
    REJECTED: "rejected",
  },
  PayPalProvider: ({ children }: { children: ReactNode }) => children,
  usePayPal: () => ({ sdkInstance: {}, loadingStatus: "resolved", error: null }),
  usePayPalSubscriptionPaymentSession: () => ({
    error: null,
    isPending: false,
    handleClick: vi.fn(),
    handleCancel: vi.fn(),
    handleDestroy: vi.fn(),
  }),
}));
import { BillingSettings } from "../src/components/account/BillingSettings";

const user = {
  id: "user-1",
  email: "user@example.com",
  user_metadata: {},
} as User;

function summary(
  status: BillingSubscriptionStatus | null,
  overrides: Partial<BillingSummary> = {},
): BillingSummary {
  const paid = status === "active" || status === "trialing";
  const base = {
    plan: paid ? "zoption_pro" : "free",
    entitlementSource: paid ? "paypal" : null,
    provider: status ? "paypal" : null,
    status,
    interval: status ? "month" : null,
    currentPeriodEndsAt: status ? "2026-08-30T00:00:00.000Z" : null,
    scheduledChangeAt: null,
    cancelAtPeriodEnd: false,
    subscriptionPlan: status ? "pro" : null,
    pendingChange: null,
    coveredBy: null,
    canChangePlan: false,
    pendingCheckout: null,
    canCheckout: status === null || status === "canceled",
    canManageBilling: status !== null,
    canManageSponsoredSeats: false,
    nonTerminalSubscriptionCount: status && status !== "canceled" ? 1 : 0,
    usages: [
      {
        feature: "ai_usage",
        used: 2,
        limit: paid ? 2_000 : 500,
        periodKind: "calendar_month",
        periodStartedAt: "2026-07-01T00:00:00.000Z",
        resetsAt: "2026-08-01T00:00:00.000Z",
      },
      {
        feature: "file_import",
        used: 1,
        limit: paid ? 10 : 1,
        periodKind: "calendar_month",
        periodStartedAt: "2026-07-01T00:00:00.000Z",
        resetsAt: "2026-08-01T00:00:00.000Z",
      },
    ],
    allowances: [{ resource: "custom_category", used: 1, limit: paid ? null : 4 }],
  } satisfies BillingSummary;
  return {
    ...base,
    ...overrides,
    entitlementSource: overrides.entitlementSource ?? base.entitlementSource,
    canManageSponsoredSeats: overrides.canManageSponsoredSeats ?? base.canManageSponsoredSeats,
  };
}

function CurrentLocation() {
  const location = useLocation();
  return (
    <output data-testid="current-location">{`${location.pathname}${location.search}${location.hash}`}</output>
  );
}

function renderSettings(
  value: BillingSummary,
  initialEntry = "/app/settings",
  reconciliations?: BillingCheckoutReconciliation[],
) {
  apiMocks.getBillingSummary.mockResolvedValue(value);
  const defaultReconciliation = {
    outcome: "pending",
    summary: {
      ...value,
      pendingCheckout: {
        provider: "paypal",
        plan: "pro",
        interval: "month",
        createdAt: "2026-08-01T00:00:00.000Z",
        expiresAt: "2099-08-01T00:15:00.000Z",
      },
      canCheckout: false,
    },
  } satisfies BillingCheckoutReconciliation;
  const responses = reconciliations?.length ? reconciliations : [defaultReconciliation];
  apiMocks.reconcileBillingCheckout.mockReset();
  for (const response of responses) {
    apiMocks.reconcileBillingCheckout.mockResolvedValueOnce(response);
  }
  apiMocks.reconcileBillingCheckout.mockResolvedValue(responses[responses.length - 1]!);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <BillingSettings user={user} />
        <CurrentLocation />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("BillingSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.addSponsoredProSeat.mockResolvedValue({});
    apiMocks.cancelBillingSubscription.mockResolvedValue({ cancellationRequested: true });
    apiMocks.getBillingProviderConfig.mockResolvedValue({
      provider: "paypal",
      clientId: "public-client-id",
      environment: "sandbox",
    });
    apiMocks.getSponsoredProSeats.mockResolvedValue({
      activeCount: 0,
      availableCount: 5,
      pendingCount: 0,
      seats: [],
    });
    apiMocks.startBillingCheckout.mockResolvedValue({
      approvalUrl: "https://www.sandbox.paypal.com/checkoutnow?token=test",
      subscriptionId: "I-test",
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it.each([
    ["active", "Zoption Pro is active"],
    ["trialing", "Your Zoption Pro trial is active"],
    ["past_due", "Your payment needs attention"],
    ["paused", "Your subscription is paused"],
    ["canceled", "Your previous subscription has ended"],
  ] as const)("describes the %s subscription state", async (status, heading) => {
    renderSettings(summary(status));

    expect(await screen.findByText(heading)).toBeInTheDocument();
  });

  it("describes the no-card Zoption trial apart from a provider trial", async () => {
    // `summary` treats a null entitlement override as unset, so clear it afterwards.
    renderSettings({
      ...summary("trialing", {
        provider: null,
        interval: null,
        canCheckout: true,
        canManageBilling: false,
        nonTerminalSubscriptionCount: 0,
      }),
      entitlementSource: null,
    });

    expect(await screen.findByText(/No card is needed/)).toBeInTheDocument();
    expect(screen.getByText(/Trial ends/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose a plan" })).toBeInTheDocument();
  });

  it("keeps the provider trial copy for a paid trial", async () => {
    renderSettings(summary("trialing"));

    expect(
      await screen.findByText("Your trial currently includes Pro access and limits."),
    ).toBeInTheDocument();
  });

  it("describes permanent complementary Pro without a renewal date", async () => {
    renderSettings(
      summary(null, {
        plan: "zoption_pro",
        entitlementSource: "platform_admin",
        canCheckout: true,
      }),
    );

    expect(
      await screen.findByText("Your permanent complimentary Pro access is active"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Renews|Period ends/)).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("restores payment confirmation from a durable pending checkout", async () => {
    const pending = summary(null, {
      pendingCheckout: {
        provider: "paypal",
        plan: "pro",
        interval: "month",
        createdAt: "2026-08-01T00:00:00.000Z",
        expiresAt: "2099-08-01T00:15:00.000Z",
      },
      canCheckout: false,
    });
    renderSettings(pending);

    expect(await screen.findByText("Confirming your payment")).toBeInTheDocument();
    expect(screen.queryByText("You’re using the Free plan")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose a plan" })).not.toBeInTheDocument();
    expect(apiMocks.reconcileBillingCheckout).toHaveBeenCalledTimes(1);
  });

  it("shows durable review copy after the PayPal confirmation window expires", async () => {
    const pending = summary(null, {
      pendingCheckout: {
        provider: "paypal",
        plan: "pro",
        interval: "month",
        createdAt: "2026-08-01T00:00:00.000Z",
        expiresAt: "2026-08-01T00:15:00.000Z",
      },
      canCheckout: false,
    });
    renderSettings(pending, "/app/settings#plan-and-billing", [
      { outcome: "review_required", summary: pending },
    ]);

    expect(await screen.findByText("PayPal confirmation needs more time")).toBeInTheDocument();
    expect(screen.getByText(/No paid access has been granted yet/i)).toBeInTheDocument();
    expect(screen.getByText(/do not start another subscription/i)).toBeInTheDocument();
  });

  it("lets a user in the review state start a new checkout once the abandoned checkout is closed", async () => {
    const pending = summary(null, {
      pendingCheckout: {
        provider: "paypal",
        plan: "pro",
        interval: "month",
        createdAt: "2026-08-01T00:00:00.000Z",
        expiresAt: "2026-08-01T00:15:00.000Z",
      },
      canCheckout: false,
    });
    const closed = summary(null, { pendingCheckout: null, canCheckout: true });
    renderSettings(pending, "/app/settings#plan-and-billing", [
      { outcome: "review_required", summary: pending },
      { outcome: "closed", summary: closed },
    ]);

    const startButton = await screen.findByRole("button", { name: "Start a new checkout" });
    fireEvent.click(startButton);

    expect(await screen.findByRole("dialog", { name: "Choose a plan" })).toBeInTheDocument();
  });

  it("automatically reflects an activated checkout in Plan and billing", async () => {
    vi.useFakeTimers();
    const freeSummary = summary(null);
    renderSettings(freeSummary, "/app/settings?checkout=completed#plan-and-billing");

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText("Confirming your payment")).toBeInTheDocument();

    apiMocks.getBillingSummary.mockResolvedValue(summary("active"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    expect(screen.getByText("Zoption Pro is active")).toBeInTheDocument();
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/app/settings#plan-and-billing",
    );
    expect(screen.queryByText("Confirming your payment")).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Thank you for upgrading Zoption!" }),
    ).toBeInTheDocument();
  });

  it("keeps checking after the fast window and preserves unrelated URL state", async () => {
    vi.useFakeTimers();
    const freeSummary = summary(null);
    renderSettings(freeSummary, "/app/settings?checkout=completed&source=account#plan-and-billing");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(18_000);
    });

    expect(screen.getByText("Confirming your payment")).toBeInTheDocument();
    expect(screen.queryByText("You’re using the Free plan")).not.toBeInTheDocument();
    expect(screen.getByText(/Zoption is still checking/i)).toBeInTheDocument();
    expect(screen.queryByText("Current plan")).not.toBeInTheDocument();
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/app/settings?checkout=completed&source=account#plan-and-billing",
    );

    apiMocks.getBillingSummary.mockResolvedValue(summary("active"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(screen.getByText("Zoption Pro is active")).toBeInTheDocument();
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/app/settings?source=account#plan-and-billing",
    );
  });

  it("retries canonical reconciliation until PayPal confirms the subscription", async () => {
    vi.useFakeTimers();
    const pending = summary(null, {
      pendingCheckout: {
        provider: "paypal",
        plan: "pro",
        interval: "month",
        createdAt: "2026-08-01T00:00:00.000Z",
        expiresAt: "2099-08-01T00:15:00.000Z",
      },
      canCheckout: false,
    });
    const active = summary("active");
    renderSettings(pending, "/app/settings?checkout=completed&source=account#plan-and-billing", [
      { outcome: "pending", summary: pending },
      { outcome: "confirmed", summary: active },
    ]);
    apiMocks.getBillingSummary.mockImplementation(async () =>
      apiMocks.reconcileBillingCheckout.mock.calls.length >= 2 ? active : pending,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(apiMocks.reconcileBillingCheckout).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Confirming your payment")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8_000);
    });
    expect(apiMocks.reconcileBillingCheckout).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(apiMocks.reconcileBillingCheckout).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Zoption Pro is active")).toBeInTheDocument();
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/app/settings?source=account#plan-and-billing",
    );

    const summaryCallsAfterConfirmation = apiMocks.getBillingSummary.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(apiMocks.reconcileBillingCheckout).toHaveBeenCalledTimes(2);
    expect(apiMocks.getBillingSummary).toHaveBeenCalledTimes(summaryCallsAfterConfirmation);
  });

  it("accepts an active PayPal summary when a webhook wins the reconciliation race", async () => {
    const pending = summary(null, {
      pendingCheckout: {
        provider: "paypal",
        plan: "pro",
        interval: "month",
        createdAt: "2026-08-01T00:00:00.000Z",
        expiresAt: "2099-08-01T00:15:00.000Z",
      },
      canCheckout: false,
    });
    const active = summary("active");
    renderSettings(pending, "/app/settings?checkout=completed#plan-and-billing", [
      { outcome: "none", summary: active },
    ]);

    expect(await screen.findByText("Zoption Pro is active")).toBeInTheDocument();
    expect(
      screen.queryByText(/could not find a payment awaiting confirmation/i),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/app/settings#plan-and-billing",
    );
  });

  it("stops bounded polling and confirms Pro through a manual status check", async () => {
    vi.useFakeTimers();
    const freeSummary = summary(null);
    renderSettings(freeSummary, "/app/settings?checkout=completed#plan-and-billing");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(128_000);
    });

    expect(screen.getByText("Confirming your payment")).toBeInTheDocument();
    expect(screen.getByText(/Payment confirmation is still pending/i)).toBeInTheDocument();
    const refresh = screen.getByRole("button", { name: "Check payment status" });
    expect(refresh).toBeEnabled();

    const callsAfterPolling = apiMocks.getBillingSummary.mock.calls.length;
    const reconciliationsAfterPolling = apiMocks.reconcileBillingCheckout.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(apiMocks.getBillingSummary).toHaveBeenCalledTimes(callsAfterPolling);
    expect(apiMocks.reconcileBillingCheckout).toHaveBeenCalledTimes(reconciliationsAfterPolling);

    const active = summary("active");
    apiMocks.reconcileBillingCheckout.mockResolvedValue({ outcome: "confirmed", summary: active });
    apiMocks.getBillingSummary.mockResolvedValue(active);
    fireEvent.click(refresh);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText("Zoption Pro is active")).toBeInTheDocument();
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/app/settings#plan-and-billing",
    );
    expect(screen.queryByRole("button", { name: "Check payment status" })).not.toBeInTheDocument();
  });

  it("keeps manual payment confirmation retryable after a refresh error", async () => {
    vi.useFakeTimers();
    const freeSummary = summary(null);
    renderSettings(freeSummary, "/app/settings?checkout=completed#plan-and-billing");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(128_000);
    });

    apiMocks.getBillingSummary.mockRejectedValueOnce(new Error("Billing status is unavailable."));
    const refresh = screen.getByRole("button", { name: "Check payment status" });
    fireEvent.click(refresh);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Billing status is unavailable.");
    expect(screen.getByText("Confirming your payment")).toBeInTheDocument();
    expect(screen.getByTestId("current-location")).toHaveTextContent("checkout=completed");
    expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled();
  });

  it("shows the Free plan with checkout when there is no subscription", async () => {
    renderSettings(summary(null));

    expect(await screen.findByText("You’re using the Free plan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose a plan" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Upgrade monthly|Upgrade annually/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Manage billing" })).not.toBeInTheDocument();
  });

  it("leads a Free account with the weekly launch promo, which opens the chooser on Weekly", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-01T10:00:00+08:00"));
    renderSettings(summary(null));

    const promo = await screen.findByRole("region", { name: "Zoption Budget, billed weekly" });
    expect(promo).toHaveTextContent("Save 23%");
    expect(promo).toHaveTextContent("Offer ends Dec 3, 2027");
    expect(screen.getAllByText("Launch promo: Was ₱35, now ₱27 a week")).toHaveLength(1);
    const trigger = screen.getByRole("button", { name: /Get ₱27 a week/ });
    fireEvent.click(trigger);

    const dialog = await screen.findByRole("dialog", { name: "Choose a plan" });
    expect(screen.getByRole("radio", { name: /^Weekly.*Launch promo/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^Zoption Budget/ })).toBeChecked();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(trigger).toHaveFocus();
  });

  it("opens the plan chooser and returns focus to its Settings trigger", async () => {
    // After the launch promo, a new checkout opens on Monthly and no promo shows.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-12-03T00:00:00+08:00"));
    renderSettings(summary(null));
    expect(await screen.findByRole("button", { name: "Choose a plan" })).toBeInTheDocument();
    expect(screen.queryByText("Launch promo")).not.toBeInTheDocument();

    const trigger = await screen.findByRole("button", { name: "Choose a plan" });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole("dialog", {
      name: "Choose a plan",
    });
    expect(screen.getByRole("button", { name: "Not now" })).toHaveFocus();
    expect(screen.getByRole("radio", { name: /^Monthly/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^Zoption Budget/ })).toBeChecked();
    expect(
      await screen.findByRole("button", { name: "Continue with Zoption Budget" }),
    ).toBeVisible();

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Choose a plan" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("places the comparison before billing and the admin console pointer", async () => {
    renderSettings(
      summary(null, {
        plan: "zoption_pro",
        entitlementSource: "platform_admin",
        canCheckout: false,
        canManageSponsoredSeats: true,
      }),
    );

    const consoleLink = await screen.findByRole("link", { name: "Open admin console" });
    const comparisonSection = screen
      .getByRole("heading", { name: "Free, Budget, and Pro, side by side" })
      .closest("section");
    const billingSection = screen
      .getByRole("heading", { name: "Plan and billing" })
      .closest("section");
    const adminSection = screen.getByRole("heading", { name: "Platform admin" }).closest("section");

    expect(consoleLink).toHaveAttribute("href", "/app/admin");
    expect(comparisonSection?.nextElementSibling).toBe(billingSection);
    expect(billingSection?.nextElementSibling).toBe(adminSection);
    expect(screen.queryByLabelText("Recipient email")).not.toBeInTheDocument();
    expect(apiMocks.getSponsoredProSeats).not.toHaveBeenCalled();
  });

  it("does not mount sponsored seat management for a non-administrator", async () => {
    renderSettings(summary(null));

    await screen.findByText("Free, Budget, and Pro, side by side");

    expect(screen.queryByRole("heading", { name: "Platform admin" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open admin console" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Recipient email")).not.toBeInTheDocument();
    expect(apiMocks.getSponsoredProSeats).not.toHaveBeenCalled();
  });

  it("shows exact Free, Budget, and Pro limits, including the category allowance", async () => {
    renderSettings(summary(null));

    expect(await screen.findByText("Free, Budget, and Pro, side by side")).toBeInTheDocument();
    expect(screen.getByText("500 per month, shared across every AI feature")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "AI actions this month" })).toHaveAttribute(
      "aria-valuenow",
      "2",
    );
    expect(screen.getByText("5 committed imports per month")).toBeInTheDocument();
    expect(screen.getByText("10 committed imports per month")).toBeInTheDocument();
    expect(
      screen.getByText("10 active custom categories, plus included starters"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("4 active custom categories, plus included starters"),
    ).toBeInTheDocument();
    expect(screen.getByText("Unlimited active custom categories")).toBeInTheDocument();
    expect(screen.getByText("Weekly cashflow view")).toBeInTheDocument();
    expect(screen.getAllByText("Adds monthly and six-month cashflow views")).toHaveLength(2);
    expect(screen.getByRole("progressbar", { name: "Active custom categories" })).toHaveAttribute(
      "aria-valuenow",
      "1",
    );
  });

  it("labels the comparison and clearly identifies the Free plan as current", async () => {
    renderSettings(summary(null));

    const regions = await screen.findAllByRole("region", {
      name: "Free, Budget, and Pro, side by side",
    });
    const comparison = regions.find((el) => el.getAttribute("tabindex") === "0")!;
    const table = within(comparison).getByRole("table", {
      name: "Free, Zoption Budget, and Zoption Pro features",
    });
    const freeHeader = within(table).getByRole("columnheader", { name: /Free\s*Current plan/ });
    const proHeader = within(table).getByRole("columnheader", { name: "Zoption Pro" });

    expect(comparison).toHaveAttribute("tabindex", "0");
    expect(comparison).toHaveAttribute(
      "aria-describedby",
      "billing-plan-comparison-description billing-plan-scroll-hint",
    );
    expect(freeHeader).toHaveAttribute("aria-current", "true");
    expect(proHeader).not.toHaveAttribute("aria-current");
    expect(within(table).getAllByText("Current plan")).toHaveLength(1);
    expect(screen.queryByText(/Effective plan:/)).not.toBeInTheDocument();
  });

  it("identifies Zoption Pro as current for active subscriptions", async () => {
    renderSettings(summary("active"));

    const table = await screen.findByRole("table", {
      name: "Free, Zoption Budget, and Zoption Pro features",
    });
    const freeHeader = within(table).getByRole("columnheader", { name: "Free" });
    const proHeader = within(table).getByRole("columnheader", {
      name: /Zoption Pro\s*Current plan/,
    });

    expect(freeHeader).not.toHaveAttribute("aria-current");
    expect(proHeader).toHaveAttribute("aria-current", "true");
    expect(within(table).getAllByText("Current plan")).toHaveLength(1);
  });

  it("uses capability flags for billing actions", async () => {
    renderSettings(
      summary("past_due", {
        canCheckout: false,
        canManageBilling: true,
      }),
    );

    expect(await screen.findByText(/new checkout is unavailable/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose a plan" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel renewal" })).not.toBeInTheDocument();
  });

  it("warns when PayPal reports duplicate ongoing subscriptions", async () => {
    renderSettings(summary("active", { nonTerminalSubscriptionCount: 2 }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "More than one ongoing subscription",
    );
  });

  it("shows a brief neutral message when PayPal checkout is canceled", async () => {
    renderSettings(summary(null), "/app/settings?checkout=cancelled#plan-and-billing");

    expect(
      await screen.findByText(/PayPal checkout was closed.*verified subscription status/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/app/settings#plan-and-billing",
    );
  });

  it("waits for a verified cancellation before updating the billing state", async () => {
    vi.useFakeTimers();
    const active = summary("active");
    const canceled = summary("canceled", {
      plan: "zoption_pro",
      entitlementSource: "paypal",
      cancelAtPeriodEnd: true,
      pendingCheckout: null,
      canCheckout: false,
      nonTerminalSubscriptionCount: 0,
    });
    apiMocks.getBillingSummary
      .mockResolvedValueOnce(active)
      .mockResolvedValueOnce(active)
      .mockResolvedValueOnce(canceled);
    renderSettings(active);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const trigger = screen.getByRole("button", { name: "Cancel renewal" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Cancel renewal?" });
    expect(dialog).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel renewal" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(apiMocks.cancelBillingSubscription).toHaveBeenCalledWith({
      key: "user:user-1",
      userId: "user-1",
    });
    expect(screen.getByText("Confirming your cancellation")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    expect(
      screen.getByText("Your Zoption Pro access remains available until the paid period ends"),
    ).toBeInTheDocument();
    expect(screen.getByText("Period ends Aug 30, 2026")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel renewal" })).not.toBeInTheDocument();
  });
});
