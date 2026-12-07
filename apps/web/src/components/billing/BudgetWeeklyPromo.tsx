import { ArrowRight, Sparkles } from "lucide-react";
import { useId } from "react";

import type { WeeklyPromoOffer } from "./billingPlans";
import "./BudgetWeeklyPromo.css";

/** The promo price with the regular one struck through; screen readers hear one sentence. */
export function PromoPrice({ offer, size }: { offer: WeeklyPromoOffer; size: "hero" | "inline" }) {
  return (
    <span className={`budget-promo-price ${size}`}>
      <span className="sr-only">{offer.accessibleLabel}</span>
      <span className="budget-promo-price-now" aria-hidden="true">
        {offer.price}
        <small>/week</small>
      </span>
      <s className="budget-promo-price-was" aria-hidden="true">
        {offer.regularPrice}
      </s>
    </span>
  );
}

/**
 * The weekly Budget launch promo as an always-dark brand panel, so it reads as the lead offer on
 * every theme without a gradient. Callers render it only while `budgetWeeklyPromo()` returns one.
 */
export function BudgetWeeklyPromoBanner({
  offer,
  headingLevel = 3,
  action,
}: {
  offer: WeeklyPromoOffer;
  headingLevel?: 2 | 3;
  action?: { label: string; onClick: (trigger: HTMLButtonElement) => void };
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const titleId = useId();
  return (
    <section className="budget-promo-banner" aria-labelledby={titleId}>
      <div className="budget-promo-copy">
        <span className="budget-promo-badge">
          <Sparkles size={12} aria-hidden="true" />
          Launch promo
        </span>
        <Heading id={titleId}>Zoption Budget, billed weekly</Heading>
        <p>
          {offer.price}/week locked in while you stay subscribed. Offer ends {offer.endsOn}.
        </p>
      </div>
      <div className="budget-promo-offer">
        <PromoPrice offer={offer} size="hero" />
        <span className="budget-promo-save">Save {offer.savePercent}%</span>
        {action && (
          <button
            className="budget-promo-action"
            type="button"
            onClick={(event) => action.onClick(event.currentTarget)}
          >
            {action.label} <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
