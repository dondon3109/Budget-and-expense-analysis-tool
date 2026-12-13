import type { BillingInterval } from "@zoption/shared";
import { Hono } from "hono";

import {
  cancelRefundedPayPalSubscription,
  getPayPalSale,
  getPayPalSubscription,
  isPayPalCheckoutPending,
  isValidPayPalWebhookHeaders,
  normalizePayPalSubscriptionStatus,
  verifyPayPalWebhook,
} from "../billing/paypal";
import { applySubscriptionEventAndRecord } from "../billing/posthog-billing";
import type { BillingRepository } from "../db/billing";
import { HttpError } from "../errors";
import type { AppEnvironment, Bindings } from "../types";
import { afterResponse } from "./remittances";

const SUBSCRIPTION_EVENT_TYPES = new Set([
  "BILLING.SUBSCRIPTION.ACTIVATED",
  "BILLING.SUBSCRIPTION.UPDATED",
  "BILLING.SUBSCRIPTION.SUSPENDED",
  "BILLING.SUBSCRIPTION.CANCELLED",
  "BILLING.SUBSCRIPTION.EXPIRED",
  "BILLING.SUBSCRIPTION.PAYMENT.FAILED",
  "PAYMENT.SALE.COMPLETED",
  "PAYMENT.SALE.REFUNDED",
  "PAYMENT.SALE.REVERSED",
  "PAYMENT.CAPTURE.REVERSED",
  "CUSTOMER.DISPUTE.CREATED",
]);

/**
 * Money taken back for good: a full refund, or a sale or capture reversal (which is also how a
 * lost chargeback arrives). These events terminate the subscription locally with the provider
 * status recorded here, because PayPal keeps reporting the agreement itself as ACTIVE, and
 * cancel the agreement at PayPal so it bills no further cycle. A partial refund changes nothing.
 * An opened dispute (`CUSTOMER.DISPUTE.CREATED`) changes nothing either: the seller can still
 * win it, and a lost one arrives as a reversal.
 */
const REVOCATION_EVENT_TYPES = new Map<string, string>([
  ["PAYMENT.SALE.REFUNDED", "REFUNDED"],
  ["PAYMENT.SALE.REVERSED", "REVERSED"],
  ["PAYMENT.CAPTURE.REVERSED", "REVERSED"],
]);

interface LocalSubscription {
  providerSubscriptionId: string;
  providerCustomerId: string | null;
  providerPlanId: string;
  interval: BillingInterval | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function stringAt(value: Record<string, unknown> | null, key: string): string | null {
  const item = value?.[key];
  return typeof item === "string" && item ? item : null;
}

function canonicalTimestamp(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

/**
 * The subscription a revocation event names. Sale-linked resources usually carry the agreement
 * id; capture resources instead echo the checkout reference the subscription was created with,
 * which the checkout rows resolve. A sale resource without either is read back from PayPal,
 * whose sale record carries the agreement id.
 */
async function revokedSubscriptionId(
  env: Bindings,
  resource: Record<string, unknown> | null,
  saleAgreementId: () => Promise<string | null>,
): Promise<string | null> {
  const agreementId = stringAt(resource, "billing_agreement_id");
  if (agreementId) return agreementId;

  const checkoutReference = stringAt(resource, "custom_id");
  const row = checkoutReference ? await checkoutSubscriptionId(env, checkoutReference) : null;
  return row ?? saleAgreementId();
}

async function checkoutSubscriptionId(
  env: Bindings,
  checkoutReference: string,
): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT provider_subscription_id AS providerSubscriptionId
     FROM billing_checkout_references
     WHERE provider = 'paypal' AND id = ? AND provider_subscription_id IS NOT NULL`,
  )
    .bind(checkoutReference)
    .first<{ providerSubscriptionId: string }>();
  return row?.providerSubscriptionId ?? null;
}

async function localSubscription(
  env: Bindings,
  providerSubscriptionId: string,
): Promise<LocalSubscription | null> {
  return env.DB.prepare(
    `SELECT provider_subscription_id AS providerSubscriptionId,
            provider_customer_id AS providerCustomerId,
            provider_plan_id AS providerPlanId,
            interval
     FROM billing_subscriptions
     WHERE provider = 'paypal' AND provider_subscription_id = ?`,
  )
    .bind(providerSubscriptionId)
    .first<LocalSubscription>();
}

export function createPayPalWebhookRoutes(repository: BillingRepository) {
  const routes = new Hono<AppEnvironment>();

  routes.post("/", async (context) => {
    const webhookHeaders = {
      authAlgo: context.req.header("paypal-auth-algo"),
      certUrl: context.req.header("paypal-cert-url"),
      transmissionId: context.req.header("paypal-transmission-id"),
      transmissionSignature: context.req.header("paypal-transmission-sig"),
      transmissionTime: context.req.header("paypal-transmission-time"),
    };
    if (!isValidPayPalWebhookHeaders(context.env, webhookHeaders)) {
      throw new HttpError(400, "invalid_webhook", "Invalid webhook request.");
    }

    const rawBody = await context.req.text();
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new HttpError(400, "invalid_webhook", "Invalid webhook request.");
    }

    // Verification runs on the raw signed bytes; the parsed payload below only reads fields.
    const verified = await verifyPayPalWebhook(context.env, rawBody, webhookHeaders);
    if (!verified) throw new HttpError(400, "invalid_webhook", "Invalid webhook request.");

    const event = asRecord(payload);
    const eventId = stringAt(event, "id");
    const eventType = stringAt(event, "event_type");
    const occurredAt = canonicalTimestamp(stringAt(event, "create_time"));
    const resource = asRecord(event?.resource);
    if (!event || !eventId || !eventType || !occurredAt) {
      throw new HttpError(400, "invalid_webhook", "Invalid webhook request.");
    }
    if (!SUBSCRIPTION_EVENT_TYPES.has(eventType)) return context.json({ received: true });

    if (eventType === "CUSTOMER.DISPUTE.CREATED") {
      // Logged only: access and the agreement stay until the dispute is lost, which PayPal
      // reports as a sale or capture reversal.
      console.log(
        JSON.stringify({
          message: "PayPal dispute opened; no access change",
          eventId,
          resourceId: stringAt(resource, "dispute_id") ?? stringAt(resource, "id"),
        }),
      );
      return context.json({ received: true });
    }

    const revokedProviderStatus = REVOCATION_EVENT_TYPES.get(eventType);
    if (revokedProviderStatus) {
      let saleAgreementId = (): Promise<string | null> => Promise.resolve(null);
      if (eventType === "PAYMENT.SALE.REFUNDED") {
        // The refund resource names only the refunded amount; the sale's state says whether
        // the whole payment is now refunded. A provider failure answers 502, so PayPal retries.
        const saleId = stringAt(resource, "sale_id");
        const sale = saleId ? await getPayPalSale(context.env, saleId) : null;
        if (sale?.state !== "refunded") {
          console.log(
            JSON.stringify({
              message: "PayPal partial refund; no access change",
              eventId,
              saleId,
              saleState: sale?.state ?? null,
            }),
          );
          return context.json({ received: true });
        }
        saleAgreementId = () => Promise.resolve(sale.billingAgreementId);
      } else if (eventType === "PAYMENT.SALE.REVERSED") {
        // The resource is the reversed sale itself.
        const saleId = stringAt(resource, "id");
        if (saleId) {
          saleAgreementId = async () =>
            (await getPayPalSale(context.env, saleId)).billingAgreementId;
        }
      }
      const providerSubscriptionId = await revokedSubscriptionId(
        context.env,
        resource,
        saleAgreementId,
      );
      const subscription = providerSubscriptionId
        ? await localSubscription(context.env, providerSubscriptionId)
        : null;
      if (!subscription) {
        // Nothing local matches this payment, so there is nothing to revoke and no retry
        // would change that. The identifiers are logged for a manual billing review.
        console.warn(
          JSON.stringify({
            message: "PayPal revocation event was not matched to a subscription",
            eventId,
            eventType,
            resourceId: stringAt(resource, "id"),
            resourceType: stringAt(event, "resource_type"),
          }),
        );
        return context.json({ received: true });
      }

      const applyOutcome = await applySubscriptionEventAndRecord(
        repository,
        context.env,
        (work) => afterResponse(context, work),
        {
          provider: "paypal",
          providerEventId: eventId,
          type: eventType,
          occurredAt,
          providerSubscriptionId: subscription.providerSubscriptionId,
          providerCustomerId: subscription.providerCustomerId,
          providerProductId: null,
          providerPlanId: subscription.providerPlanId,
          providerStatus: revokedProviderStatus,
          // Terminal immediately: the paid period is over at the moment the money was taken back.
          // The plan may no longer be sellable, so the revocation skips the plan check and keeps
          // the interval already recorded for this subscription.
          status: "canceled",
          interval: subscription.interval,
          currentPeriodEndsAt: occurredAt,
          scheduledChangeAt: null,
          cancelAtPeriodEnd: false,
          checkoutReference: null,
          revocation: true,
        },
      );
      // A retried delivery finds the row already revoked (`duplicate_or_stale`) and cancels
      // again, so a cancel that failed the first time is retried with the webhook, and the
      // daily reconciliation retries one PayPal stopped redelivering.
      const revoked = applyOutcome === "applied" || applyOutcome === "duplicate_or_stale";
      let providerCancel: "cancelled" | "already_ended" | "skipped" = "skipped";
      if (revoked) {
        try {
          providerCancel = await cancelRefundedPayPalSubscription(
            context.env,
            subscription.providerSubscriptionId,
          );
        } catch (error) {
          // Access stays revoked; answering 5xx makes PayPal redeliver (up to 25 attempts over
          // three days), and the daily reconciliation retries after that.
          console.error(
            JSON.stringify({
              message: "PayPal agreement could not be cancelled after a revocation",
              eventId,
              eventType,
              subscriptionId: subscription.providerSubscriptionId,
              errorCode: error instanceof HttpError ? error.code : "unknown",
            }),
          );
          throw new HttpError(
            502,
            "billing_provider_error",
            "The billing provider could not cancel the subscription.",
          );
        }
      }
      console.log(
        JSON.stringify({
          message: "PayPal revocation processed",
          eventId,
          eventType,
          subscriptionId: subscription.providerSubscriptionId,
          applyOutcome,
          providerCancel,
        }),
      );
      return context.json({ received: true });
    }

    const subscriptionId =
      eventType === "PAYMENT.SALE.COMPLETED"
        ? stringAt(resource, "billing_agreement_id")
        : stringAt(resource, "id");
    if (!subscriptionId) throw new HttpError(400, "invalid_webhook", "Invalid webhook request.");

    const subscription = await getPayPalSubscription(context.env, subscriptionId);
    if (isPayPalCheckoutPending(subscription.status)) {
      console.warn(
        JSON.stringify({
          message: "PayPal webhook canonical state is still pending",
          eventId,
          eventType,
          subscriptionId,
          providerStatus: subscription.status,
        }),
      );
      throw new HttpError(
        503,
        "billing_provider_pending",
        "The billing provider has not finalized the subscription yet.",
      );
    }

    const canonicalStatus = normalizePayPalSubscriptionStatus(subscription.status);
    const status =
      eventType === "BILLING.SUBSCRIPTION.PAYMENT.FAILED" && canonicalStatus === "active"
        ? "past_due"
        : canonicalStatus;
    if (!status || !subscription.statusUpdatedAt) {
      throw new HttpError(
        503,
        "billing_provider_pending",
        "The billing provider returned an incomplete subscription status.",
      );
    }
    if (
      status === "active" &&
      (!subscription.currentPeriodEndsAt ||
        new Date(subscription.currentPeriodEndsAt).getTime() <= Date.now())
    ) {
      throw new HttpError(
        503,
        "billing_provider_pending",
        "The billing provider has not confirmed the paid period yet.",
      );
    }

    const applyOutcome = await applySubscriptionEventAndRecord(
      repository,
      context.env,
      (work) => afterResponse(context, work),
      {
        provider: "paypal",
        providerEventId: eventId,
        type: eventType,
        occurredAt,
        providerSubscriptionId: subscription.id,
        providerCustomerId: subscription.payerId,
        providerProductId: null,
        providerPlanId: subscription.planId,
        providerStatus: subscription.status,
        status,
        interval: null,
        currentPeriodEndsAt: subscription.currentPeriodEndsAt,
        scheduledChangeAt: null,
        cancelAtPeriodEnd: status === "canceled",
        checkoutReference: subscription.customId,
      },
    );
    if (applyOutcome === "unmatched" || applyOutcome === "rejected_plan") {
      console.warn(
        JSON.stringify({
          message: "PayPal webhook subscription was not applied",
          eventId,
          eventType,
          subscriptionId,
          providerStatus: subscription.status,
          applyOutcome,
        }),
      );
      throw new HttpError(
        503,
        "billing_provider_pending",
        "The billing provider subscription could not be matched yet.",
      );
    }

    console.log(
      JSON.stringify({
        message: "PayPal webhook processed",
        eventId,
        eventType,
        subscriptionId,
        providerStatus: subscription.status,
        applyOutcome,
      }),
    );
    return context.json({ received: true });
  });

  return routes;
}
