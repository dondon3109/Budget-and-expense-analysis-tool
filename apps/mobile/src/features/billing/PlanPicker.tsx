import {
  isPlanIntervalOffered,
  isPromoPlanInterval,
  PLAN_NAMES,
  type BillingInterval,
  type BillingPlanKey,
  type BillingProvider,
  type SubscribedPlan,
} from "@zoption/shared";
import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";

import type { PlanChoice } from "@/api/billing";
import { Button, SelectionField } from "@/ui/components";
import { useZoptionTheme } from "@/ui/theme-provider";
import { radii, spacing, typography } from "@/ui/tokens";

import {
  INTERVAL_LABELS,
  offeredIntervals,
  PLAN_PITCH,
  planPriceLabel,
  weeklyPromoCopy,
  type WeeklyPromoCopy,
} from "./billing-copy";
import type { CheckoutBusy } from "./use-plan-checkout";

/**
 * The Android app ships only through Google Play, whose Payments policy allows no other way to
 * buy or change a subscription in the app, nor prices or links that point to one. Until Google
 * Play Billing ships, Android shows no plan picker; a plan bought on the web still applies.
 */
export function sellsPlansInApp(): boolean {
  return Platform.OS !== "android";
}

interface PlanPickerProps {
  plans: readonly BillingPlanKey[];
  suggestedPlan: BillingPlanKey;
  /** The plan already paid for; the picker then switches it instead of starting a checkout. */
  current: SubscribedPlan | null;
  busy: CheckoutBusy | null;
  onCheckout: (choice: PlanChoice, provider: BillingProvider) => void;
  onChange: (choice: PlanChoice) => void;
}

/**
 * The weekly Budget launch promo, shown above the picker on a new checkout. It only restyles the
 * weekly price the picker already sells, and adds no link of its own.
 */
function WeeklyPromoCard({ promo }: { promo: WeeklyPromoCopy }) {
  const theme = useZoptionTheme();
  return (
    <View
      accessible
      accessibilityLabel={
        "Launch promo. Zoption Budget, billed weekly. " +
        promo.accessibleLabel +
        ". Save " +
        promo.savePercent +
        "%. " +
        promo.price +
        " a week locked in while you stay subscribed. Offer ends " +
        promo.endsOn +
        "."
      }
      style={[
        styles.promo,
        { borderColor: theme.colors.brand, backgroundColor: theme.colors.brandSoft },
      ]}
    >
      <View style={styles.promoRow}>
        <Text
          style={[
            typography.caption,
            styles.badge,
            { backgroundColor: theme.colors.brand, color: theme.colors.onBrand },
          ]}
        >
          LAUNCH PROMO
        </Text>
        <Text style={[typography.label, { color: theme.colors.brand }]}>
          Save {promo.savePercent}%
        </Text>
      </View>
      <Text style={[typography.headline, { color: theme.colors.text }]}>
        Zoption Budget, billed weekly
      </Text>
      <View style={styles.priceRow}>
        <Text style={[typography.display, styles.price, { color: theme.colors.brand }]}>
          {promo.price}
        </Text>
        <Text style={[typography.label, { color: theme.colors.text }]}>/ week</Text>
        <Text style={[typography.body, styles.was, { color: theme.colors.textMuted }]}>
          {promo.regularPrice}
        </Text>
      </View>
      <Text style={[typography.callout, { color: theme.colors.text }]}>
        {promo.price} a week locked in while you stay subscribed. Offer ends {promo.endsOn}.
      </Text>
    </View>
  );
}

/** Plan and interval choice, then Dodo or PayPal checkout, or a switch of the current plan. */
export function PlanPicker({
  plans,
  suggestedPlan,
  current,
  busy,
  onCheckout,
  onChange,
}: PlanPickerProps) {
  const theme = useZoptionTheme();
  // Read each render so the promo disappears on its own once it ends.
  const promo = weeklyPromoCopy();
  const [plan, setPlan] = useState<BillingPlanKey>(suggestedPlan);
  // A new Budget checkout opens on the weekly promo, the lead offer while it runs.
  const [interval, setIntervalChoice] = useState<BillingInterval>(
    () =>
      current?.interval ?? (promo && isPromoPlanInterval(suggestedPlan, "week") ? "week" : "month"),
  );
  const choice = { plan, interval };
  const unchanged = current !== null && current.plan === plan && current.interval === interval;
  const showPromo =
    promo !== null && current === null && plans.some((id) => isPromoPlanInterval(id, "week"));

  // Only Budget is sold weekly: picking week moves the choice onto a plan that offers it, and
  // picking a plan that does not offer the interval moves it to monthly.
  function selectInterval(next: BillingInterval) {
    setIntervalChoice(next);
    if (!isPlanIntervalOffered(plan, next)) {
      setPlan(plans.find((id) => isPlanIntervalOffered(id, next)) ?? plan);
    }
  }

  function selectPlan(next: BillingPlanKey) {
    setPlan(next);
    if (!isPlanIntervalOffered(next, interval)) setIntervalChoice("month");
  }

  function intervalDetail(id: BillingInterval): string | undefined {
    if (id === "year") return "2 months free";
    if (id !== "week") return undefined;
    if (promo && plans.some((planId) => isPromoPlanInterval(planId, id))) {
      return "Launch promo: " + promo.price + " / week, was " + promo.regularPrice;
    }
    return "Zoption Budget only";
  }

  return (
    <View className="gap-3">
      {showPromo ? <WeeklyPromoCard promo={promo} /> : null}
      <SelectionField
        label="Billing interval"
        value={interval}
        options={offeredIntervals(plans).map((id) => ({
          id,
          label: INTERVAL_LABELS[id],
          detail: intervalDetail(id),
        }))}
        placeholder="Monthly"
        sheetTitle="Billing interval"
        onSelect={(value) => selectInterval(value as BillingInterval)}
      />
      <SelectionField
        label="Plan"
        value={plan}
        options={plans.map((id) => ({
          id,
          label: PLAN_NAMES[id],
          detail: isPlanIntervalOffered(id, interval)
            ? planPriceLabel(id, interval, current)
            : planPriceLabel(id, "month") + ", billed monthly or yearly",
        }))}
        placeholder={PLAN_NAMES[suggestedPlan]}
        sheetTitle="Plan"
        onSelect={(value) => selectPlan(value as BillingPlanKey)}
      />
      <Text style={[typography.body, { color: theme.colors.textMuted }]}>{PLAN_PITCH[plan]}</Text>
      {current ? (
        <>
          <Button
            loading={busy === "change"}
            disabled={busy !== null || unchanged}
            onPress={() => onChange(choice)}
          >
            {unchanged ? "Current plan" : `Switch to ${PLAN_NAMES[plan]}`}
          </Button>
          <Text style={[typography.caption, { color: theme.colors.textMuted }]}>
            Upgrades start now. A smaller plan starts when the current paid period ends.
          </Text>
        </>
      ) : (
        <>
          <Button
            loading={busy === "dodo-checkout"}
            disabled={busy !== null}
            onPress={() => onCheckout(choice, "dodo")}
          >
            {`Continue with ${PLAN_NAMES[plan]}`}
          </Button>
          <Text style={[typography.caption, { color: theme.colors.textMuted }]}>
            Pay by card, Apple Pay, or Google Pay. Dodo Payments is the merchant of record for this
            option.
          </Text>
          <Button
            variant="secondary"
            loading={busy === "checkout"}
            disabled={busy !== null}
            onPress={() => onCheckout(choice, "paypal")}
          >
            Continue with PayPal
          </Button>
          <Text style={[typography.caption, { color: theme.colors.textMuted }]}>
            Checkout opens in your browser. The Zoption server verifies the payment before paid
            access starts.
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  promo: {
    gap: spacing.xs,
    padding: spacing.lg,
    borderWidth: 2,
    borderRadius: radii.lg,
  },
  promoRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  badge: {
    overflow: "hidden",
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radii.sm,
    letterSpacing: 0.6,
  },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: spacing.xs },
  price: { fontSize: 34, lineHeight: 38 },
  was: { textDecorationLine: "line-through" },
});
