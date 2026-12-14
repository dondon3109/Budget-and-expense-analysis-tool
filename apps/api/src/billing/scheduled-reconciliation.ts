import type { BillingRepository } from "../db/billing";
import { HttpError } from "../errors";
import type { Bindings } from "../types";
import { cancelRefundedDodoSubscription } from "./dodo";
import { cancelRefundedPayPalSubscription } from "./paypal";
import { reconcileBillingCheckout } from "./reconciliation";

export interface ScheduledBillingReconciliationResult {
  checked: number;
  confirmed: number;
  closed: number;
  pending: number;
  failed: number;
}

export async function reconcileDueBillingCheckouts(
  repository: BillingRepository,
  env: Bindings,
  limit = 25,
): Promise<ScheduledBillingReconciliationResult> {
  const due = await repository.listDuePendingCheckouts(env, limit);
  const result: ScheduledBillingReconciliationResult = {
    checked: 0,
    confirmed: 0,
    closed: 0,
    pending: 0,
    failed: 0,
  };

  for (const checkout of due) {
    result.checked += 1;
    try {
      const reconciliation = await reconcileBillingCheckout(repository, env, checkout.tenantId);
      if (reconciliation.outcome === "confirmed") result.confirmed += 1;
      else if (reconciliation.outcome === "closed") result.closed += 1;
      else result.pending += 1;
    } catch (error) {
      result.failed += 1;
      console.error(
        JSON.stringify({
          message: "Scheduled billing reconciliation failed",
          checkoutReference: checkout.reference,
          subscriptionId: checkout.providerSubscriptionId,
          errorCode: error instanceof Error ? error.name : "unknown_error",
        }),
      );
    }
  }

  return result;
}

export interface RevokedSubscriptionCancelResult {
  checked: number;
  cancelled: number;
  alreadyEnded: number;
  failed: number;
}

/**
 * Retries the provider cancel for subscriptions revoked by a full refund or a lost dispute.
 * The webhook cancels at once and the provider redelivers a failure (PayPal up to 25 attempts
 * over three days, Dodo 8 over about 27 hours); this daily pass covers a cancel still owed after
 * that. The same idempotent helpers read the provider first, so an ended subscription is only
 * marked confirmed. A failure is logged for a manual billing review and retried the next day,
 * after the rows not tried as recently.
 */
export async function retryRevokedSubscriptionCancels(
  repository: BillingRepository,
  env: Bindings,
  limit = 25,
): Promise<RevokedSubscriptionCancelResult> {
  const due = await repository.listRevokedUncancelledSubscriptions(env, limit);
  const result: RevokedSubscriptionCancelResult = {
    checked: 0,
    cancelled: 0,
    alreadyEnded: 0,
    failed: 0,
  };

  for (const subscription of due) {
    result.checked += 1;
    try {
      const outcome =
        subscription.provider === "paypal"
          ? await cancelRefundedPayPalSubscription(env, subscription.providerSubscriptionId)
          : await cancelRefundedDodoSubscription(env, subscription.providerSubscriptionId);
      if (outcome === "cancelled") result.cancelled += 1;
      else result.alreadyEnded += 1;
      await repository.recordProviderCancelCheck(env, subscription, true);
    } catch (error) {
      result.failed += 1;
      console.error(
        JSON.stringify({
          message: "Revoked subscription could not be cancelled at the provider",
          provider: subscription.provider,
          subscriptionId: subscription.providerSubscriptionId,
          errorCode: error instanceof HttpError ? error.code : "unknown_error",
        }),
      );
      await repository.recordProviderCancelCheck(env, subscription, false);
    }
  }

  return result;
}
