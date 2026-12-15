import {
  BUDGET_WEEKLY_PROMO,
  isBudgetWeeklyPromoActive,
  planRegularPriceMinor,
  type BillingInterval,
  type BillingPlanKey,
} from "@zoption/shared";

const wholePesos = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  maximumFractionDigits: 0,
});

/** Plan prices are whole pesos, so the division is exact. */
export function pesos(amountMinor: number): string {
  return wholePesos.format(amountMinor / 100);
}

/** A plan's regular price, such as "₱149". */
export function regularPrice(plan: BillingPlanKey, interval: BillingInterval): string {
  return pesos(planRegularPriceMinor(plan, interval));
}

export interface WeeklyPromo {
  price: string;
  regularPrice: string;
  savePercent: number;
  /** "Dec 3, 2027", the Manila day new checkouts stop getting the promo price. */
  endsOn: string;
  /** The end instant, which the site script uses to hide promo markup a stale build still has. */
  endsAt: string;
  /** For a screen reader, since the struck-through regular price is only visual. */
  accessibleLabel: string;
}

/**
 * The weekly Budget launch promo at `at`, or null outside it. Pages render at build time, so a
 * build made after the promo ends ships no promo, and `data-promo-ends-at` hides it in an older one.
 */
export function weeklyPromo(at: Date = new Date()): WeeklyPromo | null {
  if (!isBudgetWeeklyPromoActive(at)) return null;
  const { priceMinor, regularPriceMinor, endsAt } = BUDGET_WEEKLY_PROMO;
  const price = pesos(priceMinor);
  const regular = pesos(regularPriceMinor);
  return {
    price,
    regularPrice: regular,
    savePercent: Math.round(((regularPriceMinor - priceMinor) * 100) / regularPriceMinor),
    endsOn: new Intl.DateTimeFormat("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "Asia/Manila",
    }).format(new Date(endsAt)),
    endsAt,
    accessibleLabel: `Was ${regular}, now ${price} a week`,
  };
}
