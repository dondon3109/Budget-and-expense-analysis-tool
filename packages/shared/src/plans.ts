// The paid plan catalog: which tier each plan grants, what each tier allows, and what each plan
// costs. The Worker enforces these limits; the web app, the phone, and the pricing page read the
// same numbers so a price or limit changes in one place.

import { billingIntervals, type BillingFeature, type BillingInterval } from "./billing";

/** What a workspace or person is entitled to. Also the plan name the billing summary reports. */
export const billingTiers = ["free", "zoption_budget", "zoption_pro"] as const;
export type BillingTier = (typeof billingTiers)[number];

/** A plan someone can buy. Family plans cover a family and give each member the matching tier. */
export const billingPlanKeys = ["budget", "pro", "family_budget", "family_pro"] as const;
export type BillingPlanKey = (typeof billingPlanKeys)[number];

export const personalBillingPlans = ["budget", "pro"] as const;
export type PersonalBillingPlan = (typeof personalBillingPlans)[number];

export const familyBillingPlans = ["family_budget", "family_pro"] as const;
export type FamilyBillingPlan = (typeof familyBillingPlans)[number];

/**
 * A family is `unpaid` until its first plan (owner only, Free limits, no invitations), `active`
 * while a plan covers it, and `lapsed` once that ends (read only for everyone).
 */
export const familyPlanStates = ["unpaid", "active", "lapsed"] as const;
export type FamilyPlanState = (typeof familyPlanStates)[number];

export const PLAN_TIER: Record<BillingPlanKey, BillingTier> = {
  budget: "zoption_budget",
  pro: "zoption_pro",
  family_budget: "zoption_budget",
  family_pro: "zoption_pro",
};

export const PLAN_NAMES: Record<BillingPlanKey, string> = {
  budget: "Zoption Budget",
  pro: "Zoption Pro",
  family_budget: "Family Budget",
  family_pro: "Family Pro",
};

export const TIER_NAMES: Record<BillingTier, string> = {
  free: "Free",
  zoption_budget: "Zoption Budget",
  zoption_pro: "Zoption Pro",
};

/** The billing intervals each plan is sold at. Only Zoption Budget has a weekly plan. */
export const PLAN_INTERVALS: Record<BillingPlanKey, readonly BillingInterval[]> = {
  budget: ["week", "month", "year"],
  pro: ["month", "year"],
  family_budget: ["month", "year"],
  family_pro: ["month", "year"],
};

export function isPlanIntervalOffered(plan: BillingPlanKey, interval: BillingInterval): boolean {
  return PLAN_INTERVALS[plan].includes(interval);
}

/**
 * Regular prices in centavos, for the intervals in `PLAN_INTERVALS`. A year costs ten months; a
 * week costs about a quarter of a month.
 */
export const PLAN_PRICES_MINOR: Record<BillingPlanKey, Partial<Record<BillingInterval, number>>> = {
  budget: { week: 3_500, month: 14_900, year: 149_000 },
  pro: { month: 24_900, year: 249_000 },
  family_budget: { month: 49_900, year: 499_000 },
  family_pro: { month: 79_900, year: 799_000 },
};

/**
 * Launch promo: Zoption Budget weekly at ₱27 instead of ₱35 for anyone who subscribes from
 * 2026-12-03 until 2027-12-03 (Manila). A promo subscriber keeps ₱27 for as long as that
 * subscription renews: the providers hold it as a separate ₱27 plan, so the Worker only decides
 * which plan a new checkout opens. After the end date new checkouts get the regular ₱35 plan.
 */
export const BUDGET_WEEKLY_PROMO = {
  plan: "budget",
  interval: "week",
  priceMinor: 2_700,
  regularPriceMinor: 3_500,
  startsAt: "2026-12-03T00:00:00+08:00",
  endsAt: "2027-12-03T00:00:00+08:00",
} as const satisfies {
  plan: BillingPlanKey;
  interval: BillingInterval;
  priceMinor: number;
  regularPriceMinor: number;
  startsAt: string;
  endsAt: string;
};

export function isBudgetWeeklyPromoActive(at: Date = new Date()): boolean {
  const time = at.getTime();
  return (
    time >= Date.parse(BUDGET_WEEKLY_PROMO.startsAt) &&
    time < Date.parse(BUDGET_WEEKLY_PROMO.endsAt)
  );
}

/** Whether a new checkout for this plan and interval gets the promo price at `at`. */
export function isPromoPlanInterval(
  plan: BillingPlanKey,
  interval: BillingInterval,
  at: Date = new Date(),
): boolean {
  return (
    plan === BUDGET_WEEKLY_PROMO.plan &&
    interval === BUDGET_WEEKLY_PROMO.interval &&
    isBudgetWeeklyPromoActive(at)
  );
}

/** The regular price, in centavos. Throws for an interval the plan is not sold at. */
export function planRegularPriceMinor(plan: BillingPlanKey, interval: BillingInterval): number {
  const price = PLAN_PRICES_MINOR[plan][interval];
  if (price === undefined) throw new Error(`${plan} is not sold per ${interval}`);
  return price;
}

/** What a new checkout pays at `at`, in centavos: the promo price while it runs. */
export function planPriceMinor(
  plan: BillingPlanKey,
  interval: BillingInterval,
  at: Date = new Date(),
): number {
  if (isPromoPlanInterval(plan, interval, at)) return BUDGET_WEEKLY_PROMO.priceMinor;
  return planRegularPriceMinor(plan, interval);
}

/** The plan someone pays for, and whether they signed up at the launch promo price. */
export interface SubscribedPlan {
  plan: BillingPlanKey;
  interval: BillingInterval;
  /** From the billing summary; absent means the regular price. */
  onLaunchPromo?: boolean;
}

/**
 * What `plan` at `interval` costs someone paying for `current`, in centavos. Their own plan renews
 * at the price they signed up at, so a launch promo subscriber keeps ₱27 after the promo ends and
 * a regular weekly subscriber sees ₱35 while it runs. Any other plan is what a new checkout pays.
 */
export function subscriberPlanPriceMinor(
  plan: BillingPlanKey,
  interval: BillingInterval,
  current: SubscribedPlan | null,
  at: Date = new Date(),
): number {
  if (current?.plan !== plan || current.interval !== interval) {
    return planPriceMinor(plan, interval, at);
  }
  const promoPlan = plan === BUDGET_WEEKLY_PROMO.plan && interval === BUDGET_WEEKLY_PROMO.interval;
  if (current.onLaunchPromo === true && promoPlan) return BUDGET_WEEKLY_PROMO.priceMinor;
  return planRegularPriceMinor(plan, interval);
}

export interface TierLimits {
  /** Monthly pools, reset on the first of each Manila month. */
  monthly: Record<BillingFeature, number>;
  /** Active custom categories; null is unlimited. */
  customCategories: number | null;
}

export const TIER_LIMITS: Record<BillingTier, TierLimits> = {
  free: { monthly: { ai_usage: 500, file_import: 1 }, customCategories: 4 },
  zoption_budget: { monthly: { ai_usage: 1_000, file_import: 5 }, customCategories: 10 },
  zoption_pro: { monthly: { ai_usage: 2_000, file_import: 10 }, customCategories: null },
};

/** Free 0, Budget 1, Pro 2. Higher always includes everything below it. */
export function tierRank(tier: BillingTier): number {
  return billingTiers.indexOf(tier);
}

export function isPaidTier(tier: BillingTier): boolean {
  return tier !== "free";
}

export function isFamilyPlan(plan: BillingPlanKey): plan is FamilyBillingPlan {
  return plan === "family_budget" || plan === "family_pro";
}

/**
 * Whether moving between two plans of the same kind is an upgrade (applies now) or a downgrade
 * (applies when the paid period ends). A higher tier wins; at the same tier, a longer interval is the
 * upgrade (week, then month, then year).
 */
export function planChangeDirection(
  from: { plan: BillingPlanKey; interval: BillingInterval },
  to: { plan: BillingPlanKey; interval: BillingInterval },
): "upgrade" | "downgrade" | "same" {
  const tierDifference = tierRank(PLAN_TIER[to.plan]) - tierRank(PLAN_TIER[from.plan]);
  if (tierDifference > 0) return "upgrade";
  if (tierDifference < 0) return "downgrade";
  const intervalDifference =
    billingIntervals.indexOf(to.interval) - billingIntervals.indexOf(from.interval);
  if (intervalDifference === 0) return "same";
  return intervalDifference > 0 ? "upgrade" : "downgrade";
}
