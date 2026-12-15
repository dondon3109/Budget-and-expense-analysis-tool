// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  familyBillingPlans,
  personalBillingPlans,
  type BillingInterval,
  type BillingPlanKey,
} from "@zoption/shared";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  changeBillingPlan: vi.fn(),
  getBillingProviderConfig: vi.fn(),
  startBillingCheckout: vi.fn(),
}));
const openBillingCheckout = vi.hoisted(() => vi.fn());
const paypalMocks = vi.hoisted(() => ({
  providerProps: vi.fn(),
  usePayPal: vi.fn(),
  useSubscriptionSession: vi.fn(),
}));

vi.mock("../src/lib/api", () => apiMocks);
vi.mock("../src/lib/billingCheckout", () => ({ openBillingCheckout }));
vi.mock("@paypal/react-paypal-js/sdk-v6", () => ({
  INSTANCE_LOADING_STATE: {
    PENDING: "pending",
    RESOLVED: "resolved",
    REJECTED: "rejected",
  },
  PayPalProvider: ({ children, ...props }: { children: ReactNode }) => {
    paypalMocks.providerProps(props);
    return children;
  },
  usePayPal: paypalMocks.usePayPal,
  usePayPalSubscriptionPaymentSession: paypalMocks.useSubscriptionSession,
}));

import { PlanCheckoutDialog } from "../src/components/billing/PlanCheckoutDialog";

const workspace = { key: "user:user-1" as const, userId: "user-1" };

// Inside and after the weekly Budget launch promo (2026-12-03 to 2027-12-03, Manila).
const DURING_PROMO = new Date("2027-03-01T10:00:00+08:00");
const AFTER_PROMO = new Date("2027-12-03T00:00:00+08:00");

function renderDialog(
  options: {
    unavailable?: string | null;
    current?: { plan: BillingPlanKey; interval: BillingInterval; onLaunchPromo?: boolean };
    onChanged?: () => void;
    plans?: readonly BillingPlanKey[];
    suggestedPlan?: BillingPlanKey;
  } = {},
) {
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <PlanCheckoutDialog
        open
        workspace={workspace}
        plans={options.plans ?? personalBillingPlans}
        suggestedPlan={options.suggestedPlan ?? "budget"}
        unavailable={options.unavailable ?? null}
        current={options.current}
        onClose={onClose}
        onChanged={options.onChanged}
      />
    </MemoryRouter>,
  );
  return onClose;
}

describe("PlanCheckoutDialog", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AFTER_PROMO);
    paypalMocks.usePayPal.mockReturnValue({
      sdkInstance: {},
      loadingStatus: "resolved",
      error: null,
    });
    paypalMocks.useSubscriptionSession.mockImplementation(
      (options: { createSubscription: () => Promise<{ subscriptionId: string }> }) => ({
        error: null,
        isPending: false,
        handleClick: options.createSubscription,
        handleCancel: vi.fn(),
        handleDestroy: vi.fn(),
      }),
    );
    apiMocks.getBillingProviderConfig.mockResolvedValue({
      provider: "paypal",
      clientId: "public-client-id",
      environment: "sandbox",
    });
    apiMocks.startBillingCheckout.mockResolvedValue({
      approvalUrl: "https://www.sandbox.paypal.com/checkoutnow?token=test",
      subscriptionId: "I-test",
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("opens a new Budget checkout on the weekly launch promo while it runs", async () => {
    vi.setSystemTime(DURING_PROMO);
    renderDialog();

    const promo = screen.getByRole("region", { name: "Zoption Budget, billed weekly" });
    expect(promo).toHaveTextContent("Launch promo");
    expect(promo).toHaveTextContent("Save 23%");
    expect(promo).toHaveTextContent("₱27/week locked in while you stay subscribed");
    expect(promo).toHaveTextContent("Offer ends Dec 3, 2027");
    expect(screen.getAllByText("Was ₱35, now ₱27 a week").length).toBeGreaterThan(0);
    expect(screen.getByRole("radio", { name: /^Weekly.*Launch promo/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^Zoption Budget/ })).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Continue with Zoption Budget" }));
    await vi.waitFor(() =>
      expect(openBillingCheckout).toHaveBeenCalledWith(
        workspace,
        { plan: "budget", interval: "week" },
        "dodo",
      ),
    );
  });

  it("moves Pro to monthly and weekly back to Budget, since only Budget is sold weekly", () => {
    vi.setSystemTime(DURING_PROMO);
    renderDialog();

    fireEvent.click(screen.getByRole("radio", { name: /^Zoption Pro/ }));
    expect(screen.getByRole("radio", { name: /^Monthly/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Continue with Zoption Pro" })).toBeEnabled();

    fireEvent.click(screen.getByRole("radio", { name: /^Weekly/ }));
    expect(screen.getByRole("radio", { name: /^Zoption Budget/ })).toBeChecked();
  });

  it("sells the weekly plan plainly at the regular price once the promo ends", () => {
    renderDialog();

    expect(screen.queryByText("Launch promo")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Monthly/ })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /^Weekly/ }));
    expect(screen.getByText("₱35")).toBeInTheDocument();
  });

  it("offers no weekly interval or promo for family plans", () => {
    vi.setSystemTime(DURING_PROMO);
    renderDialog({ plans: familyBillingPlans, suggestedPlan: "family_budget" });

    expect(screen.queryByRole("radio", { name: /^Weekly/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Launch promo")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Monthly/ })).toBeChecked();
  });

  it("starts Dodo Payments checkout for the suggested plan and chosen interval", async () => {
    renderDialog();

    expect(screen.getByRole("radio", { name: /^Zoption Budget/ })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /^Yearly/ }));
    expect(screen.getByText("₱1,490")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Zoption Budget" }));

    await vi.waitFor(() =>
      expect(openBillingCheckout).toHaveBeenCalledWith(
        workspace,
        { plan: "budget", interval: "year" },
        "dodo",
      ),
    );
    expect(apiMocks.startBillingCheckout).not.toHaveBeenCalled();
  });

  it("starts the PayPal subscription for the plan picked", async () => {
    renderDialog();

    fireEvent.click(screen.getByRole("radio", { name: /^Zoption Pro/ }));
    expect(screen.getByText("₱249")).toBeInTheDocument();
    const continueWithPayPal = await screen.findByRole("button", { name: "Continue with PayPal" });
    expect(paypalMocks.providerProps).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: "public-client-id", environment: "sandbox" }),
    );
    fireEvent.click(continueWithPayPal);

    expect(apiMocks.startBillingCheckout).toHaveBeenCalledWith(workspace, {
      plan: "pro",
      interval: "month",
    });
    expect(openBillingCheckout).not.toHaveBeenCalled();
  });

  it("starts at Not now, confines Tab to the dialog, and closes without checkout", () => {
    const onClose = renderDialog();
    const notNow = screen.getByRole("button", { name: "Not now" });

    expect(notNow).toHaveFocus();
    fireEvent.keyDown(notNow, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Close plan options" })).toHaveFocus();

    fireEvent.click(notNow);
    expect(onClose).toHaveBeenCalledOnce();
    expect(openBillingCheckout).not.toHaveBeenCalled();
  });

  it("keeps the hosted PayPal checkout available when the provider config fails", async () => {
    apiMocks.getBillingProviderConfig.mockRejectedValue(
      new Error("Secure checkout is unavailable."),
    );
    openBillingCheckout.mockResolvedValue(undefined);
    renderDialog();

    fireEvent.click(await screen.findByRole("button", { name: "Continue on PayPal" }));

    expect(openBillingCheckout).toHaveBeenCalledWith(
      workspace,
      { plan: "budget", interval: "month" },
      "paypal",
    );
  });

  it("keeps SDK initialization pending without creating a subscription session early", async () => {
    paypalMocks.usePayPal.mockReturnValue({
      sdkInstance: null,
      loadingStatus: "pending",
      error: null,
    });
    renderDialog();

    expect(await screen.findByRole("button", { name: "Preparing PayPal…" })).toBeDisabled();
    expect(paypalMocks.useSubscriptionSession).not.toHaveBeenCalled();
  });

  it("offers hosted checkout when the PayPal SDK provider fails", async () => {
    paypalMocks.usePayPal.mockReturnValue({
      sdkInstance: null,
      loadingStatus: "rejected",
      error: new Error("no sdk instance available"),
    });
    openBillingCheckout.mockResolvedValue(undefined);
    renderDialog();

    expect(
      await screen.findByText(/PayPal's secure payment window could not be prepared/i),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Continue on PayPal" }));

    expect(openBillingCheckout).toHaveBeenCalledWith(workspace, {
      plan: "budget",
      interval: "month",
    });
  });

  it("explains why checkout is unavailable and closes on Escape", () => {
    const onClose = renderDialog({ unavailable: "Payment confirmation is already in progress." });

    expect(screen.getByText("Checkout unavailable")).toBeInTheDocument();
    expect(screen.getByText("Payment confirmation is already in progress.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Continue with/ })).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("switches a paid plan instead of selling a new one", async () => {
    apiMocks.changeBillingPlan.mockResolvedValue({ outcome: "applied", approvalUrl: null });
    const onChanged = vi.fn();
    const onClose = renderDialog({ current: { plan: "budget", interval: "month" }, onChanged });

    expect(screen.getByRole("radio", { name: /^Zoption Budget.*Current plan/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Switch to Zoption Budget" })).toBeDisabled();
    expect(apiMocks.getBillingProviderConfig).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("radio", { name: /^Zoption Pro/ }));
    expect(screen.getByText(/The new plan starts now/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch to Zoption Pro" }));

    const choice = { plan: "pro", interval: "month" };
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(apiMocks.changeBillingPlan).toHaveBeenCalledWith(workspace, choice);
    expect(onChanged).toHaveBeenCalledWith({ outcome: "applied", approvalUrl: null }, choice);
  });

  it("keeps a promo subscriber's current weekly plan at ₱27 after the promo ends", () => {
    vi.setSystemTime(new Date("2028-01-15T12:00:00+08:00"));
    renderDialog({ current: { plan: "budget", interval: "week", onLaunchPromo: true } });

    const currentCard = screen.getByRole("radio", { name: /^Zoption Budget.*Current plan/ });
    expect(currentCard).toBeChecked();
    expect(currentCard.closest("label")).toHaveTextContent("₱27/ week");
    expect(currentCard.closest("label")).toHaveTextContent("Launch promo, locked in");
    expect(screen.getByRole("radio", { name: /^Weekly/ }).closest("label")).toHaveTextContent(
      "₱27/week",
    );
    expect(screen.queryByText("₱35")).not.toBeInTheDocument();
  });

  it("shows a regular weekly subscriber ₱35 for their plan while the promo runs", () => {
    vi.setSystemTime(DURING_PROMO);
    renderDialog({ current: { plan: "budget", interval: "week" } });

    const currentCard = screen.getByRole("radio", { name: /^Zoption Budget.*Current plan/ });
    expect(currentCard.closest("label")).toHaveTextContent("₱35/ week");
    expect(currentCard.closest("label")).not.toHaveTextContent("Launch promo");
  });
});
