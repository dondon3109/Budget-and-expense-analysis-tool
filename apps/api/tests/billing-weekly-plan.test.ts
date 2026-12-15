import type { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vitest";

import { changePlan, startCheckout } from "../src/billing/checkout";
import { configuredPlan, configuredPlanId } from "../src/billing/plan-ids";
import { billingRepository } from "../src/db/billing";
import { tenantBootstrapRepository, tenantIdForUser } from "../src/db/tenants";
import type { Bindings } from "../src/types";
import { createD1TestDatabase } from "./helpers/d1-test-harness";

// Zoption Budget weekly: a regular ₱35 plan and a ₱27 launch promo plan at each provider. New
// checkouts open the promo plan until 2027-12-03 00:00 Manila; both map back to Budget weekly.

const TENANT_ID = tenantIdForUser("payer");
const PERIOD_END = "2099-01-01T00:00:00.000Z";
const LAST_PROMO_MOMENT = new Date("2027-12-02T23:59:59.999+08:00");
const PROMO_END = new Date("2027-12-03T00:00:00+08:00");
const databases: DatabaseSync[] = [];

const PLAN_IDS = {
  PAYPAL_BUDGET_WEEKLY_PLAN_ID: "P-budget-week",
  PAYPAL_BUDGET_WEEKLY_PROMO_PLAN_ID: "P-budget-week-promo",
  PAYPAL_BUDGET_MONTHLY_PLAN_ID: "P-budget-month",
  PAYPAL_PRO_MONTHLY_PLAN_ID: "P-pro-month",
  DODO_BUDGET_WEEKLY_PRODUCT_ID: "pdt_budget_week",
  DODO_BUDGET_WEEKLY_PROMO_PRODUCT_ID: "pdt_budget_week_promo",
  DODO_BUDGET_MONTHLY_PRODUCT_ID: "pdt_budget_month",
  DODO_PRO_MONTHLY_PRODUCT_ID: "pdt_pro_month",
} satisfies Partial<Bindings>;

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setup(subscription?: {
  plan: "budget" | "pro";
  interval: "week" | "month";
  providerPlanId?: string;
}) {
  const { binding, database } = createD1TestDatabase();
  databases.push(database);
  const env = {
    DB: binding,
    DODO_PAYMENTS_ENVIRONMENT: "test_mode",
    DODO_PAYMENTS_API_KEY: "dodo-key",
    ...PLAN_IDS,
  } as Bindings;
  await tenantBootstrapRepository.bootstrap(env, { id: "payer" });
  if (subscription) {
    database
      .prepare(
        `INSERT INTO billing_subscriptions (
           provider, provider_subscription_id, tenant_id, provider_customer_id, provider_plan_id,
           plan, provider_status, status, interval, current_period_ends_at, cancel_at_period_end,
           last_provider_occurred_at, last_provider_event_id
         ) VALUES ('dodo', 'sub-1', ?, 'customer', ?, ?, 'active', 'active', ?, ?, 0,
                   '2026-12-03T00:00:00.000Z', 'event-1')`,
      )
      .run(
        TENANT_ID,
        subscription.providerPlanId ?? `pdt_${subscription.plan}_${subscription.interval}`,
        subscription.plan,
        subscription.interval,
        PERIOD_END,
      );
  }
  const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json({ id: "sub-1" }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return { env, fetchMock };
}

describe("weekly Zoption Budget plan ids", () => {
  it.each([
    ["paypal", "P-budget-week-promo", "P-budget-week", "P-budget-month"],
    ["dodo", "pdt_budget_week_promo", "pdt_budget_week", "pdt_budget_month"],
  ] as const)(
    "opens the %s promo plan until the promo ends",
    async (provider, promo, regular, monthly) => {
      const { env } = await setup();

      expect(configuredPlanId(env, provider, "budget", "week", LAST_PROMO_MOMENT)).toBe(promo);
      expect(configuredPlanId(env, provider, "budget", "week", PROMO_END)).toBe(regular);
      expect(configuredPlanId(env, provider, "budget", "month", LAST_PROMO_MOMENT)).toBe(monthly);
    },
  );

  it.each([
    ["paypal", "P-budget-week-promo"],
    ["paypal", "P-budget-week"],
    ["dodo", "pdt_budget_week_promo"],
    ["dodo", "pdt_budget_week"],
  ] as const)("maps %s plan %s back to Budget weekly", async (provider, planId) => {
    const { env } = await setup();

    expect(configuredPlan(env, provider, planId)).toEqual({ plan: "budget", interval: "week" });
  });

  it("maps the Play weekly base plan only for Budget", async () => {
    const { env } = await setup();

    expect(configuredPlan(env, "google_play", "zoption_budget:weekly")).toEqual({
      plan: "budget",
      interval: "week",
    });
    expect(configuredPlan(env, "google_play", "zoption_pro:weekly")).toBeNull();
  });
});

describe("weekly Zoption Budget checkout", () => {
  it("records the promo plan on a checkout opened before the promo ends", async () => {
    const { env } = await setup();
    vi.useFakeTimers({ toFake: ["Date"], now: LAST_PROMO_MOMENT });

    const checkout = await billingRepository.createCheckoutReference(env, TENANT_ID, {
      plan: "budget",
      interval: "week",
      provider: "dodo",
      familyTenantId: null,
    });

    expect(checkout.providerPlanId).toBe("pdt_budget_week_promo");
  });

  it("records the regular plan on a checkout opened once the promo ends", async () => {
    const { env } = await setup();
    vi.useFakeTimers({ toFake: ["Date"], now: PROMO_END });

    const checkout = await billingRepository.createCheckoutReference(env, TENANT_ID, {
      plan: "budget",
      interval: "week",
      provider: "paypal",
      familyTenantId: null,
    });

    expect(checkout.providerPlanId).toBe("P-budget-week");
  });

  it("refuses Zoption Pro weekly before opening a checkout", async () => {
    const { env, fetchMock } = await setup();

    await expect(
      startCheckout(billingRepository, env, TENANT_ID, {
        plan: "pro",
        interval: "week",
        provider: "dodo",
        familyTenantId: null,
      }),
    ).rejects.toMatchObject({ status: 400, code: "invalid_request" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("weekly Zoption Budget plan changes", () => {
  it("treats weekly to monthly as an upgrade charged now", async () => {
    const { env, fetchMock } = await setup({ plan: "budget", interval: "week" });

    await expect(
      changePlan(billingRepository, env, TENANT_ID, null, { plan: "budget", interval: "month" }),
    ).resolves.toEqual({ outcome: "applied", approvalUrl: null });

    const call = fetchMock.mock.calls[0];
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      product_id: "pdt_budget_month",
      proration_billing_mode: "prorated_immediately",
    });
  });

  it("refuses a change to Zoption Pro weekly", async () => {
    const { env, fetchMock } = await setup({ plan: "budget", interval: "month" });

    await expect(
      changePlan(billingRepository, env, TENANT_ID, null, { plan: "pro", interval: "week" }),
    ).rejects.toMatchObject({ status: 400, code: "invalid_request" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("weekly Zoption Budget billing summary", () => {
  // Read after the promo ends: a promo subscriber still renews at ₱27, so the summary says so.
  const AFTER_PROMO = new Date("2028-01-15T12:00:00+08:00");

  it("reports a promo subscription after the promo ends", async () => {
    const { env } = await setup({
      plan: "budget",
      interval: "week",
      providerPlanId: "pdt_budget_week_promo",
    });
    vi.useFakeTimers({ toFake: ["Date"], now: AFTER_PROMO });

    const summary = await billingRepository.getSummary(env, TENANT_ID);

    expect(summary).toMatchObject({ subscriptionPlan: "budget", interval: "week" });
    expect(summary.onLaunchPromo).toBe(true);
  });

  it.each([
    ["the regular weekly plan", "week", "pdt_budget_week"],
    ["a monthly plan", "month", "pdt_budget_month"],
  ] as const)("omits the promo key for %s", async (_name, interval, providerPlanId) => {
    const { env } = await setup({ plan: "budget", interval, providerPlanId });
    vi.useFakeTimers({ toFake: ["Date"], now: AFTER_PROMO });

    const summary = await billingRepository.getSummary(env, TENANT_ID);

    expect(summary.interval).toBe(interval);
    expect("onLaunchPromo" in summary).toBe(false);
  });
});
