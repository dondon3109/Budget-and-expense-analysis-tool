import { describe, expect, it } from "vitest";

import { BUDGET_WEEKLY_PROMO, PLAN_PRICES_MINOR } from "../packages/shared/src/plans";
import { PAYPAL_PLANS } from "./paypal-plans.mjs";

const INTERVAL_NAMES = { week: "WEEKLY", month: "MONTHLY", year: "ANNUAL" };

describe("PayPal plan catalog", () => {
  it("charges what the app shows for every plan and interval, and the launch promo", () => {
    const variable = (plan, interval) =>
      `PAYPAL_${plan.toUpperCase()}_${INTERVAL_NAMES[interval]}_PLAN_ID`;
    const expected = Object.entries(PLAN_PRICES_MINOR).flatMap(([plan, prices]) =>
      Object.entries(prices).map(([interval, minor]) => [
        variable(plan, interval),
        `${minor / 100}`,
      ]),
    );
    expected.push([
      "PAYPAL_BUDGET_WEEKLY_PROMO_PLAN_ID",
      `${BUDGET_WEEKLY_PROMO.priceMinor / 100}`,
    ]);

    expect(PAYPAL_PLANS.map((entry) => [entry.variable, entry.fixedPrice]).sort()).toEqual(
      expected.sort(),
    );
  });

  it("bills each plan at its interval under a unique name", () => {
    const units = { WEEKLY: "WEEK", MONTHLY: "MONTH", ANNUAL: "YEAR" };
    for (const entry of PAYPAL_PLANS) {
      const [, interval] = /_(WEEKLY|MONTHLY|ANNUAL)_/.exec(entry.variable) ?? [];
      expect(entry.intervalUnit).toBe(units[interval]);
    }
    const names = PAYPAL_PLANS.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
