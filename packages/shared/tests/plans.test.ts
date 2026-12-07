import { describe, expect, it } from "vitest";

import { billingIntervals, googlePlayPlan } from "../src/billing";
import {
  BUDGET_WEEKLY_PROMO,
  billingPlanKeys,
  isBudgetWeeklyPromoActive,
  isPlanIntervalOffered,
  isPromoPlanInterval,
  PLAN_INTERVALS,
  PLAN_PRICES_MINOR,
  planChangeDirection,
  planPriceMinor,
  planRegularPriceMinor,
  subscriberPlanPriceMinor,
} from "../src/plans";

const PROMO_START = new Date("2026-12-03T00:00:00+08:00");
const PROMO_END = new Date("2027-12-03T00:00:00+08:00");
const justBefore = (date: Date) => new Date(date.getTime() - 1);

describe("plan intervals", () => {
  it("sells weekly only for Zoption Budget", () => {
    expect(isPlanIntervalOffered("budget", "week")).toBe(true);
    expect(isPlanIntervalOffered("pro", "week")).toBe(false);
    expect(isPlanIntervalOffered("family_budget", "week")).toBe(false);
    expect(isPlanIntervalOffered("family_pro", "week")).toBe(false);
  });

  it("prices exactly the intervals each plan is sold at", () => {
    for (const plan of billingPlanKeys) {
      expect(Object.keys(PLAN_PRICES_MINOR[plan]).sort()).toEqual([...PLAN_INTERVALS[plan]].sort());
    }
  });

  it("throws for an interval a plan is not sold at", () => {
    expect(planRegularPriceMinor("budget", "week")).toBe(3_500);
    expect(() => planRegularPriceMinor("pro", "week")).toThrow("pro is not sold per week");
  });

  it("maps a Play weekly base plan only for Zoption Budget", () => {
    expect(googlePlayPlan("zoption_budget", "weekly")).toEqual({
      plan: "budget",
      interval: "week",
    });
    expect(googlePlayPlan("zoption_pro", "weekly")).toBeNull();
    expect(googlePlayPlan("zoption_family_budget", "weekly")).toBeNull();
  });
});

describe("weekly Zoption Budget launch promo", () => {
  it("runs from 2026-12-03 until 2027-12-03 in Manila", () => {
    expect(isBudgetWeeklyPromoActive(justBefore(PROMO_START))).toBe(false);
    expect(isBudgetWeeklyPromoActive(PROMO_START)).toBe(true);
    expect(isBudgetWeeklyPromoActive(justBefore(PROMO_END))).toBe(true);
    expect(isBudgetWeeklyPromoActive(PROMO_END)).toBe(false);
  });

  it("applies only to Zoption Budget weekly", () => {
    expect(isPromoPlanInterval("budget", "week", PROMO_START)).toBe(true);
    expect(isPromoPlanInterval("budget", "month", PROMO_START)).toBe(false);
    expect(isPromoPlanInterval("family_budget", "week", PROMO_START)).toBe(false);
    expect(isPromoPlanInterval("budget", "week", PROMO_END)).toBe(false);
  });

  it("charges ₱27 while it runs and ₱35 after", () => {
    expect(planPriceMinor("budget", "week", justBefore(PROMO_END))).toBe(
      BUDGET_WEEKLY_PROMO.priceMinor,
    );
    expect(planPriceMinor("budget", "week", PROMO_END)).toBe(BUDGET_WEEKLY_PROMO.regularPriceMinor);
    expect(BUDGET_WEEKLY_PROMO.regularPriceMinor).toBe(planRegularPriceMinor("budget", "week"));
    expect(planPriceMinor("budget", "month", PROMO_START)).toBe(14_900);
  });
});

describe("subscriber plan price", () => {
  const AFTER_PROMO = new Date("2028-01-15T12:00:00+08:00");
  const weekly = { plan: "budget", interval: "week" } as const;

  it("keeps a promo subscriber at ₱27 after the promo ends", () => {
    const current = { ...weekly, onLaunchPromo: true };
    expect(subscriberPlanPriceMinor("budget", "week", current, AFTER_PROMO)).toBe(2_700);
  });

  it("shows a regular weekly subscriber ₱35 while the promo runs", () => {
    expect(subscriberPlanPriceMinor("budget", "week", weekly, PROMO_START)).toBe(3_500);
  });

  it("prices any other plan at what a new checkout pays", () => {
    const current = { ...weekly, onLaunchPromo: true };
    expect(subscriberPlanPriceMinor("budget", "month", current, AFTER_PROMO)).toBe(14_900);
    expect(subscriberPlanPriceMinor("budget", "week", null, AFTER_PROMO)).toBe(3_500);
    expect(subscriberPlanPriceMinor("budget", "week", null, PROMO_START)).toBe(2_700);
  });
});

describe("plan change direction", () => {
  it("ranks week below month below year at the same tier", () => {
    expect(billingIntervals).toEqual(["week", "month", "year"]);
    const budget = (interval: "week" | "month" | "year") => ({ plan: "budget" as const, interval });
    expect(planChangeDirection(budget("week"), budget("month"))).toBe("upgrade");
    expect(planChangeDirection(budget("week"), budget("year"))).toBe("upgrade");
    expect(planChangeDirection(budget("month"), budget("week"))).toBe("downgrade");
    expect(planChangeDirection(budget("week"), budget("week"))).toBe("same");
  });

  it("puts tier before interval", () => {
    expect(
      planChangeDirection({ plan: "budget", interval: "week" }, { plan: "pro", interval: "month" }),
    ).toBe("upgrade");
    expect(
      planChangeDirection({ plan: "pro", interval: "month" }, { plan: "budget", interval: "year" }),
    ).toBe("downgrade");
  });
});
