import {
  billingIntervals,
  billingPlanKeys,
  BUDGET_WEEKLY_PROMO,
  GOOGLE_PLAY_BASE_PLAN_IDS,
  GOOGLE_PLAY_PRODUCT_IDS,
  googlePlayPlan,
  isPlanIntervalOffered,
  isPromoPlanInterval,
  type BillingCheckoutProvider,
  type BillingInterval,
  type BillingPlanKey,
  type BillingProvider,
} from "@zoption/shared";

import { HttpError } from "../errors";
import type { Bindings } from "../types";

type PlanIdVariable = {
  [Key in keyof Bindings]-?: Bindings[Key] extends string | undefined ? Key : never;
}[keyof Bindings];

/**
 * The Worker variable holding each PayPal plan id and Dodo product id, for the intervals each plan
 * is sold at (`PLAN_INTERVALS`).
 */
const PLAN_ID_VARIABLES: Record<
  BillingCheckoutProvider,
  Record<BillingPlanKey, Partial<Record<BillingInterval, PlanIdVariable>>>
> = {
  paypal: {
    budget: {
      week: "PAYPAL_BUDGET_WEEKLY_PLAN_ID",
      month: "PAYPAL_BUDGET_MONTHLY_PLAN_ID",
      year: "PAYPAL_BUDGET_ANNUAL_PLAN_ID",
    },
    pro: { month: "PAYPAL_PRO_MONTHLY_PLAN_ID", year: "PAYPAL_PRO_ANNUAL_PLAN_ID" },
    family_budget: {
      month: "PAYPAL_FAMILY_BUDGET_MONTHLY_PLAN_ID",
      year: "PAYPAL_FAMILY_BUDGET_ANNUAL_PLAN_ID",
    },
    family_pro: {
      month: "PAYPAL_FAMILY_PRO_MONTHLY_PLAN_ID",
      year: "PAYPAL_FAMILY_PRO_ANNUAL_PLAN_ID",
    },
  },
  dodo: {
    budget: {
      week: "DODO_BUDGET_WEEKLY_PRODUCT_ID",
      month: "DODO_BUDGET_MONTHLY_PRODUCT_ID",
      year: "DODO_BUDGET_ANNUAL_PRODUCT_ID",
    },
    pro: { month: "DODO_PRO_MONTHLY_PRODUCT_ID", year: "DODO_PRO_ANNUAL_PRODUCT_ID" },
    family_budget: {
      month: "DODO_FAMILY_BUDGET_MONTHLY_PRODUCT_ID",
      year: "DODO_FAMILY_BUDGET_ANNUAL_PRODUCT_ID",
    },
    family_pro: {
      month: "DODO_FAMILY_PRO_MONTHLY_PRODUCT_ID",
      year: "DODO_FAMILY_PRO_ANNUAL_PRODUCT_ID",
    },
  },
};

/**
 * The launch promo's ₱27 weekly Zoption Budget plan (`BUDGET_WEEKLY_PROMO`). New checkouts open it
 * while the promo runs; its subscribers keep it, and its price, for as long as they renew, so it
 * maps back to Budget weekly like the regular plan.
 */
const PROMO_PLAN_ID_VARIABLES: Record<BillingCheckoutProvider, PlanIdVariable> = {
  paypal: "PAYPAL_BUDGET_WEEKLY_PROMO_PLAN_ID",
  dodo: "DODO_BUDGET_WEEKLY_PROMO_PRODUCT_ID",
};

const PLAN_ID_PREFIX: Record<BillingCheckoutProvider, string> = { paypal: "P-", dodo: "pdt_" };

/** A Play subscription row's plan id: `<product id>:<base plan id>`, fixed in `@zoption/shared`. */
export function googlePlayPlanId(plan: BillingPlanKey, interval: BillingInterval): string {
  return `${GOOGLE_PLAY_PRODUCT_IDS[plan]}:${GOOGLE_PLAY_BASE_PLAN_IDS[interval]}`;
}

/** Refuses a plan at an interval it is not sold at, such as Zoption Pro weekly. */
export function requireOfferedPlanInterval(plan: BillingPlanKey, interval: BillingInterval): void {
  if (!isPlanIntervalOffered(plan, interval)) {
    throw new HttpError(400, "invalid_request", "Choose a valid plan and billing interval.");
  }
}

/**
 * The provider plan a new subscription or plan change opens at `at`: the promo plan while the
 * weekly Budget launch promo runs, the regular plan otherwise.
 */
export function configuredPlanId(
  env: Bindings,
  provider: BillingProvider,
  plan: BillingPlanKey,
  interval: BillingInterval,
  at: Date = new Date(),
): string {
  requireOfferedPlanInterval(plan, interval);
  if (provider === "google_play") return googlePlayPlanId(plan, interval);
  const variable = isPromoPlanInterval(plan, interval, at)
    ? PROMO_PLAN_ID_VARIABLES[provider]
    : PLAN_ID_VARIABLES[provider][plan][interval];
  const value = variable ? env[variable] : undefined;
  if (typeof value !== "string" || !value.startsWith(PLAN_ID_PREFIX[provider])) {
    throw new HttpError(503, "billing_not_configured", "Billing is not configured yet.");
  }
  return value;
}

/**
 * Whether a stored provider plan id is the launch promo plan, which renews at the promo price for
 * as long as the subscription lasts. Google Play has no promo plan.
 */
export function isLaunchPromoPlanId(
  env: Bindings,
  provider: BillingProvider,
  providerPlanId: string,
): boolean {
  if (provider === "google_play") return false;
  const value = env[PROMO_PLAN_ID_VARIABLES[provider]];
  return typeof value === "string" && value.length > 0 && value === providerPlanId;
}

/** The plan and interval a provider plan id sells, or null when it is not one of ours. */
export function configuredPlan(
  env: Bindings,
  provider: BillingProvider,
  providerPlanId: string,
): { plan: BillingPlanKey; interval: BillingInterval } | null {
  if (provider === "google_play") {
    const [productId = "", basePlanId = "", ...rest] = providerPlanId.split(":");
    return rest.length === 0 ? googlePlayPlan(productId, basePlanId) : null;
  }
  if (isLaunchPromoPlanId(env, provider, providerPlanId)) {
    return { plan: BUDGET_WEEKLY_PROMO.plan, interval: BUDGET_WEEKLY_PROMO.interval };
  }
  for (const plan of billingPlanKeys) {
    for (const interval of billingIntervals) {
      const variable = PLAN_ID_VARIABLES[provider][plan][interval];
      const value = variable ? env[variable] : undefined;
      if (typeof value === "string" && value === providerPlanId) return { plan, interval };
    }
  }
  return null;
}
