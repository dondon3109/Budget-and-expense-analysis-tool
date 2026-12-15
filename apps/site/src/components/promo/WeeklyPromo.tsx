import { TIER_LIMITS } from "@zoption/shared";
import { ArrowRight, Check, Sparkles } from "lucide-react";

import { appUrl, NEW_TAB } from "../../lib/appUrl";
import type { WeeklyPromo } from "./promoOffer";
import "./WeeklyPromo.css";

/** The promo price with the regular one struck through; screen readers hear one sentence. */
function PromoPrice({ promo }: { promo: WeeklyPromo }) {
  return (
    <p className="weekly-promo-price">
      <span className="sr-only">{promo.accessibleLabel}</span>
      <span className="weekly-promo-price-now" aria-hidden="true">
        {promo.price}
        <small>/week</small>
      </span>
      <s className="weekly-promo-price-was" aria-hidden="true">
        {promo.regularPrice}
      </s>
    </p>
  );
}

const budget = TIER_LIMITS.zoption_budget;

/**
 * The pricing page's lead offer: an always-dark brand panel with the mint accent, so it stands
 * out on every theme without a gradient.
 */
export function WeeklyPromoSpotlight({ promo }: { promo: WeeklyPromo }) {
  return (
    <section
      id="weekly-promo"
      className="weekly-promo-spotlight"
      aria-labelledby="weekly-promo-title"
      data-promo-ends-at={promo.endsAt}
    >
      <div className="weekly-promo-copy">
        <span className="weekly-promo-badge">
          <Sparkles size={13} aria-hidden="true" />
          Launch promo &middot; one year only
        </span>
        <h2 id="weekly-promo-title">
          Zoption Budget for <span className="weekly-promo-accent">{promo.price} a week</span>
        </h2>
        <p>
          Every Budget feature, billed weekly. Subscribe before {promo.endsOn} and {promo.price}
          /week stays your price for as long as you stay subscribed.
        </p>
        <ul className="weekly-promo-points">
          <li>
            <Check size={16} aria-hidden="true" />
            Save {promo.savePercent}% on the regular {promo.regularPrice}/week
          </li>
          <li>
            <Check size={16} aria-hidden="true" />
            {budget.monthly.ai_usage.toLocaleString("en-PH")} AI actions a month, live voice chat,
            and {budget.monthly.file_import} imports a month
          </li>
          <li>
            <Check size={16} aria-hidden="true" />
            Price locked in while you stay subscribed; cancel renewal anytime
          </li>
        </ul>
      </div>

      <div className="weekly-promo-offer">
        <PromoPrice promo={promo} />
        <span className="weekly-promo-save">Save {promo.savePercent}%</span>
        <a className="weekly-promo-cta" href={appUrl("/signup")} {...NEW_TAB}>
          Get {promo.price} a week <ArrowRight size={16} aria-hidden="true" />
        </a>
        <a
          className="weekly-promo-secondary"
          href={appUrl("/app/settings#plan-and-billing")}
          {...NEW_TAB}
        >
          Already on Zoption? Open Plan and billing
        </a>
        <small>Offer ends {promo.endsOn}, Manila time. Billed in Philippine pesos.</small>
      </div>
    </section>
  );
}

/** A compact strip for the landing page that points at the pricing page's promo. */
export function WeeklyPromoStrip({ promo }: { promo: WeeklyPromo }) {
  return (
    <aside
      className="weekly-promo-strip"
      aria-label="Zoption Budget launch promo"
      data-promo-ends-at={promo.endsAt}
    >
      <span className="weekly-promo-badge">
        <Sparkles size={13} aria-hidden="true" />
        Launch promo
      </span>
      <p className="weekly-promo-strip-copy">
        <strong>Zoption Budget for {promo.price} a week</strong>{" "}
        <s aria-hidden="true">{promo.regularPrice}</s>
        <span className="sr-only">(was {promo.regularPrice})</span>
        <span className="weekly-promo-strip-detail">
          Save {promo.savePercent}% and keep the price while you stay subscribed. Ends{" "}
          {promo.endsOn}.
        </span>
      </p>
      <a className="weekly-promo-strip-link" href="/pricing#weekly-promo">
        See the offer <ArrowRight size={15} aria-hidden="true" />
      </a>
    </aside>
  );
}
