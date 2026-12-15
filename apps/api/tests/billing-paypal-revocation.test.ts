import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app";
import { clearPayPalAccessTokenCacheForTesting } from "../src/billing/paypal";
import { billingRepository, type BillingRepository } from "../src/db/billing";
import type { Bindings } from "../src/types";
import { createD1TestDatabase } from "./helpers/d1-test-harness";
import { allowedRateLimiter } from "./helpers/rate-limiter";

const TENANT_ID = "tenant-1";
const SUBSCRIPTION_ID = "I-subscription";
const PLAN_ID = "P-monthly";

function tokenResponse() {
  return new Response(JSON.stringify({ access_token: "access-token", expires_in: 3_600 }), {
    status: 200,
  });
}

function verifiedResponse() {
  return new Response(JSON.stringify({ verification_status: "SUCCESS" }), { status: 200 });
}

/** PayPal's read of the agreement, before the route cancels it. */
function agreementResponse(status = "ACTIVE") {
  return Response.json({ id: SUBSCRIPTION_ID, status, plan_id: PLAN_ID });
}

/** PayPal's read of a subscription sale; `refunded` only once the whole payment is returned. */
function saleResponse(state = "refunded", billingAgreementId: string | null = SUBSCRIPTION_ID) {
  return Response.json({
    id: "sale-1",
    state,
    ...(billingAgreementId ? { billing_agreement_id: billingAgreementId } : {}),
  });
}

function cancelledResponse() {
  return new Response(null, { status: 204 });
}

function headers() {
  return {
    "Content-Type": "application/json",
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-cert-url": "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-example",
    "paypal-transmission-id": "transmission-id",
    "paypal-transmission-sig": "c2lnbmF0dXJlLXNpZ25hdHVyZQ==",
    "paypal-transmission-time": new Date().toISOString(),
  };
}

/** A live Pro subscription row plus the checkout row the capture path resolves through. */
function environment(providerPlanId = PLAN_ID): {
  env: Bindings;
  subscription: () => Record<string, unknown> | undefined;
  entitlement: () => number;
} {
  const { binding, database } = createD1TestDatabase();
  database.prepare("INSERT INTO tenants (id, kind, name) VALUES (?, 'user', 'One')").run(TENANT_ID);
  database
    .prepare(
      `INSERT INTO billing_subscriptions (
         provider, provider_subscription_id, tenant_id, provider_customer_id, provider_plan_id,
         provider_status, status, interval, current_period_ends_at, cancel_at_period_end,
         last_provider_occurred_at, last_provider_event_id
       ) VALUES ('paypal', ?, ?, 'payer-id', ?, 'ACTIVE', 'active', 'month',
                 '2099-01-01T00:00:00.000Z', 0, '2026-08-01T00:00:00.000Z', 'event-1')`,
    )
    .run(SUBSCRIPTION_ID, TENANT_ID, providerPlanId);
  database
    .prepare(
      `INSERT INTO billing_checkout_references (
         id, tenant_id, provider, plan, interval, provider_plan_id, provider_subscription_id,
         expires_at, completed_at
       ) VALUES ('checkout-ref', ?, 'paypal', 'zoption_pro', 'month', ?, ?, 
                 '2026-08-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z')`,
    )
    .run(TENANT_ID, providerPlanId, SUBSCRIPTION_ID);

  return {
    env: {
      DB: binding,
      PAYPAL_ENVIRONMENT: "sandbox",
      PAYPAL_CLIENT_ID: "client-id",
      PAYPAL_CLIENT_SECRET: "client-secret",
      PAYPAL_WEBHOOK_ID: "webhook-id",
      PAYPAL_PRO_MONTHLY_PLAN_ID: PLAN_ID,
    },
    subscription: () =>
      database
        .prepare(
          `SELECT status, provider_status AS providerStatus, interval,
                  current_period_ends_at AS currentPeriodEndsAt,
                  cancel_at_period_end AS cancelAtPeriodEnd
           FROM billing_subscriptions WHERE provider_subscription_id = ?`,
        )
        .get(SUBSCRIPTION_ID) as Record<string, unknown> | undefined,
    entitlement: () => {
      const row = database
        .prepare("SELECT COUNT(*) AS count FROM effective_plan_access WHERE tenant_id = ?")
        .get(TENANT_ID) as { count: number } | undefined;
      return Number(row?.count ?? 0);
    },
  };
}

function repository(outcome: "applied" | "unmatched" = "applied") {
  return { applySubscriptionEvent: vi.fn(async () => outcome) } as unknown as BillingRepository;
}

/** `billing` is injected only when a test needs to observe the call; otherwise the real repository runs. */
async function post(env: Bindings, body: unknown, billing?: BillingRepository) {
  const app = createApp({
    ...(billing ? { billing } : {}),
    rateLimiter: allowedRateLimiter(),
    readinessCheck: vi.fn(async () => undefined),
  });
  return app.request(
    "/api/billing/paypal/webhook",
    { method: "POST", headers: headers(), body: JSON.stringify(body) },
    env,
  );
}

afterEach(() => {
  clearPayPalAccessTokenCacheForTesting();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PayPal revocation webhooks", () => {
  it("revokes Pro and cancels the agreement when a subscription payment is fully refunded", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(saleResponse("refunded"))
      .mockResolvedValueOnce(agreementResponse())
      .mockResolvedValueOnce(cancelledResponse());
    vi.stubGlobal("fetch", fetchMock);
    const { env, subscription } = environment();

    const response = await post(env, {
      id: "WH-refund",
      event_type: "PAYMENT.SALE.REFUNDED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "refund",
      resource: { id: "refund-1", sale_id: "sale-1", billing_agreement_id: SUBSCRIPTION_ID },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ received: true });
    expect(subscription()).toMatchObject({
      status: "canceled",
      providerStatus: "REFUNDED",
      currentPeriodEndsAt: "2026-08-02T00:00:00.000Z",
      cancelAtPeriodEnd: 0,
    });
    // The sale's state proves a full refund; PayPal still reports the agreement active, so it
    // is cancelled to stop the next charge.
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(String(fetchMock.mock.calls[2]?.[0])).toMatch(/\/v1\/payments\/sale\/sale-1$/);
    expect(String(fetchMock.mock.calls[3]?.[0])).toMatch(
      new RegExp(`/v1/billing/subscriptions/${SUBSCRIPTION_ID}$`),
    );
    expect(String(fetchMock.mock.calls[4]?.[0])).toMatch(
      new RegExp(`/v1/billing/subscriptions/${SUBSCRIPTION_ID}/cancel$`),
    );
    expect(fetchMock.mock.calls[4]?.[1]).toMatchObject({ method: "POST" });
  });

  it("changes nothing for a partial refund", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(saleResponse("partially_refunded"));
    vi.stubGlobal("fetch", fetchMock);
    const { env, subscription, entitlement } = environment();

    const response = await post(env, {
      id: "WH-partial-refund",
      event_type: "PAYMENT.SALE.REFUNDED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "refund",
      resource: { id: "refund-partial", sale_id: "sale-1", billing_agreement_id: SUBSCRIPTION_ID },
    });

    expect(response.status).toBe(200);
    expect(subscription()).toMatchObject({ status: "active", providerStatus: "ACTIVE" });
    expect(entitlement()).toBe(1);
    // Only the sale is read: no agreement read and no cancel.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("finds the agreement on the refunded sale when the refund resource omits it", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(saleResponse("refunded"))
      .mockResolvedValueOnce(agreementResponse())
      .mockResolvedValueOnce(cancelledResponse());
    vi.stubGlobal("fetch", fetchMock);
    const { env, subscription } = environment();

    const response = await post(env, {
      id: "WH-refund-bare",
      event_type: "PAYMENT.SALE.REFUNDED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "refund",
      resource: { id: "refund-bare", sale_id: "sale-1" },
    });

    expect(response.status).toBe(200);
    expect(subscription()).toMatchObject({ status: "canceled", providerStatus: "REFUNDED" });
    expect(String(fetchMock.mock.calls[4]?.[0])).toMatch(/\/cancel$/);
  });

  it("asks PayPal to retry when the refunded sale cannot be read", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(new Response("unavailable", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const { env, subscription } = environment();

    const response = await post(env, {
      id: "WH-refund-sale-down",
      event_type: "PAYMENT.SALE.REFUNDED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "refund",
      resource: { id: "refund-down", sale_id: "sale-1", billing_agreement_id: SUBSCRIPTION_ID },
    });

    expect(response.status).toBe(502);
    expect(subscription()).toMatchObject({ status: "active" });
  });

  it("revokes and cancels when PayPal reverses a subscription sale", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(agreementResponse())
      .mockResolvedValueOnce(cancelledResponse());
    vi.stubGlobal("fetch", fetchMock);
    const { env, subscription, entitlement } = environment();

    const response = await post(env, {
      id: "WH-sale-reversal",
      event_type: "PAYMENT.SALE.REVERSED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "sale",
      resource: { id: "sale-1", billing_agreement_id: SUBSCRIPTION_ID },
    });

    expect(response.status).toBe(200);
    expect(subscription()).toMatchObject({ status: "canceled", providerStatus: "REVERSED" });
    expect(entitlement()).toBe(0);
    expect(String(fetchMock.mock.calls[3]?.[0])).toMatch(/\/cancel$/);
  });

  it("reads the agreement from the reversed sale when the resource omits it", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(saleResponse("reversed"))
      .mockResolvedValueOnce(agreementResponse())
      .mockResolvedValueOnce(cancelledResponse());
    vi.stubGlobal("fetch", fetchMock);
    const { env, subscription, entitlement } = environment();

    const response = await post(env, {
      id: "WH-sale-reversal-bare",
      event_type: "PAYMENT.SALE.REVERSED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "sale",
      resource: { id: "sale-1", state: "reversed" },
    });

    expect(response.status).toBe(200);
    expect(String(fetchMock.mock.calls[2]?.[0])).toMatch(/\/v1\/payments\/sale\/sale-1$/);
    expect(subscription()).toMatchObject({ status: "canceled", providerStatus: "REVERSED" });
    expect(entitlement()).toBe(0);
    expect(String(fetchMock.mock.calls[4]?.[0])).toMatch(/\/cancel$/);
  });

  it("treats PayPal's 422 on cancel as an agreement already ended", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(agreementResponse())
      .mockResolvedValueOnce(new Response("{}", { status: 422 }));
    vi.stubGlobal("fetch", fetchMock);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { env } = environment();

    const response = await post(env, {
      id: "WH-sale-reversal-422",
      event_type: "PAYMENT.SALE.REVERSED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "sale",
      resource: { id: "sale-1", billing_agreement_id: SUBSCRIPTION_ID },
    });

    expect(response.status).toBe(200);
    expect(JSON.stringify(logSpy.mock.calls)).toContain("already_ended");
  });

  it("leaves access and the agreement alone when a dispute is opened", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse());
    vi.stubGlobal("fetch", fetchMock);
    const { env, subscription, entitlement } = environment();

    const response = await post(env, {
      id: "WH-matched-dispute",
      event_type: "CUSTOMER.DISPUTE.CREATED",
      create_time: "2026-08-04T00:00:00.000Z",
      resource_type: "dispute",
      resource: { id: "PP-D-2", custom_id: "checkout-ref" },
    });

    expect(response.status).toBe(200);
    // The seller can still win a dispute; a lost one arrives as a reversal.
    expect(subscription()).toMatchObject({ status: "active", providerStatus: "ACTIVE" });
    expect(entitlement()).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps access revoked and asks PayPal to retry when the cancel fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(saleResponse())
      .mockResolvedValueOnce(agreementResponse())
      .mockResolvedValueOnce(new Response("unavailable", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { env, subscription, entitlement } = environment();
    const refund = {
      id: "WH-refund-retry",
      event_type: "PAYMENT.SALE.REFUNDED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "refund",
      resource: { id: "refund-retry", sale_id: "sale-1", billing_agreement_id: SUBSCRIPTION_ID },
    };

    const failed = await post(env, refund);
    expect(failed.status).toBe(502);
    expect(subscription()).toMatchObject({ status: "canceled", providerStatus: "REFUNDED" });
    expect(entitlement()).toBe(0);
    expect(JSON.stringify(errorSpy.mock.calls)).toContain("could not be cancelled");

    // The redelivery is a duplicate locally but still cancels the agreement.
    fetchMock
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(saleResponse())
      .mockResolvedValueOnce(agreementResponse())
      .mockResolvedValueOnce(cancelledResponse());
    const retried = await post(env, refund);
    expect(retried.status).toBe(200);
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toMatch(/\/cancel$/);
    expect(subscription()).toMatchObject({ status: "canceled", providerStatus: "REFUNDED" });
  });

  it("acknowledges a redelivered refund once PayPal already cancelled the agreement", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(saleResponse())
      .mockResolvedValueOnce(agreementResponse())
      .mockResolvedValueOnce(cancelledResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(saleResponse())
      .mockResolvedValueOnce(agreementResponse("CANCELLED"));
    vi.stubGlobal("fetch", fetchMock);
    const { env } = environment();
    const refund = {
      id: "WH-refund-twice",
      event_type: "PAYMENT.SALE.REFUNDED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "refund",
      resource: { id: "refund-twice", sale_id: "sale-1", billing_agreement_id: SUBSCRIPTION_ID },
    };

    expect((await post(env, refund)).status).toBe(200);
    expect((await post(env, refund)).status).toBe(200);
    // The second delivery reads the agreement and does not cancel it twice.
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(String(fetchMock.mock.calls[7]?.[0])).not.toMatch(/\/cancel$/);
  });

  it("keeps a refunded subscription revoked through a newer provider update", async () => {
    const { env, subscription, entitlement } = environment();

    const revoke = (providerEventId: string, occurredAt: string) =>
      billingRepository.applySubscriptionEvent(env, {
        provider: "paypal",
        providerEventId,
        type: "PAYMENT.SALE.REFUNDED",
        occurredAt,
        providerSubscriptionId: SUBSCRIPTION_ID,
        providerCustomerId: "payer-id",
        providerProductId: null,
        providerPlanId: PLAN_ID,
        providerStatus: "REFUNDED",
        status: "canceled",
        interval: "month",
        currentPeriodEndsAt: occurredAt,
        scheduledChangeAt: null,
        cancelAtPeriodEnd: false,
        checkoutReference: null,
        revocation: true,
      });
    const update = (providerEventId: string, type: string, occurredAt: string) =>
      billingRepository.applySubscriptionEvent(env, {
        provider: "paypal",
        providerEventId,
        type,
        occurredAt,
        providerSubscriptionId: SUBSCRIPTION_ID,
        providerCustomerId: "payer-id",
        providerProductId: null,
        providerPlanId: PLAN_ID,
        providerStatus: "ACTIVE",
        status: "active",
        interval: "month",
        currentPeriodEndsAt: "2099-02-01T00:00:00.000Z",
        scheduledChangeAt: null,
        cancelAtPeriodEnd: false,
        checkoutReference: null,
      });

    expect(await revoke("WH-refund", "2026-08-02T00:00:00.000Z")).toBe("applied");
    expect(
      await update("WH-updated", "BILLING.SUBSCRIPTION.UPDATED", "2026-08-05T00:00:00.000Z"),
    ).toBe("duplicate_or_stale");
    expect(await update("WH-sale", "PAYMENT.SALE.COMPLETED", "2026-09-01T00:00:00.000Z")).toBe(
      "duplicate_or_stale",
    );

    expect(subscription()).toMatchObject({
      status: "canceled",
      providerStatus: "REFUNDED",
      currentPeriodEndsAt: "2026-08-02T00:00:00.000Z",
    });
    expect(entitlement()).toBe(0);
  });

  it("applies a refund even when a newer update was already stored", async () => {
    const { env, subscription, entitlement } = environment();

    const outcome = await billingRepository.applySubscriptionEvent(env, {
      provider: "paypal",
      providerEventId: "WH-late-refund",
      type: "PAYMENT.SALE.REFUNDED",
      // Older than the stored `last_provider_occurred_at` of 2026-08-01.
      occurredAt: "2026-07-31T00:00:00.000Z",
      providerSubscriptionId: SUBSCRIPTION_ID,
      providerCustomerId: "payer-id",
      providerProductId: null,
      providerPlanId: PLAN_ID,
      providerStatus: "REFUNDED",
      status: "canceled",
      interval: "month",
      currentPeriodEndsAt: "2026-07-31T00:00:00.000Z",
      scheduledChangeAt: null,
      cancelAtPeriodEnd: false,
      checkoutReference: null,
      revocation: true,
    });

    expect(outcome).toBe("applied");
    expect(subscription()).toMatchObject({ status: "canceled", providerStatus: "REFUNDED" });
    expect(entitlement()).toBe(0);
  });

  it("never lets a write that skips the update guard make a revoked row entitle again", async () => {
    const { env, entitlement } = environment();
    await billingRepository.applySubscriptionEvent(env, {
      provider: "paypal",
      providerEventId: "WH-refund",
      type: "PAYMENT.SALE.REFUNDED",
      occurredAt: "2026-08-02T00:00:00.000Z",
      providerSubscriptionId: SUBSCRIPTION_ID,
      providerCustomerId: "payer-id",
      providerProductId: null,
      providerPlanId: PLAN_ID,
      providerStatus: "REFUNDED",
      status: "canceled",
      interval: "month",
      currentPeriodEndsAt: "2026-08-02T00:00:00.000Z",
      scheduledChangeAt: null,
      cancelAtPeriodEnd: false,
      checkoutReference: null,
      revocation: true,
    });

    await env.DB.prepare(
      `UPDATE billing_subscriptions
       SET status = 'active', current_period_ends_at = '2099-01-01T00:00:00.000Z'`,
    ).run();

    expect(entitlement()).toBe(0);
  });

  it("grants a new subscription bought after a refund", async () => {
    const { env, entitlement } = environment();
    const revocation = await billingRepository.applySubscriptionEvent(env, {
      provider: "paypal",
      providerEventId: "WH-refund",
      type: "PAYMENT.SALE.REFUNDED",
      occurredAt: "2026-08-02T00:00:00.000Z",
      providerSubscriptionId: SUBSCRIPTION_ID,
      providerCustomerId: "payer-id",
      providerProductId: null,
      providerPlanId: PLAN_ID,
      providerStatus: "REFUNDED",
      status: "canceled",
      interval: "month",
      currentPeriodEndsAt: "2026-08-02T00:00:00.000Z",
      scheduledChangeAt: null,
      cancelAtPeriodEnd: false,
      checkoutReference: null,
      revocation: true,
    });
    expect(revocation).toBe("applied");
    expect(entitlement()).toBe(0);

    // PayPal approves every checkout as a new agreement id, so the new purchase is a new row.
    const checkout = await billingRepository.createCheckoutReference(env, TENANT_ID, {
      plan: "pro",
      interval: "month",
      provider: "paypal",
      familyTenantId: null,
    });
    await billingRepository.linkCheckoutSubscription(
      env,
      "paypal",
      { providerCheckoutId: null, reference: checkout.reference },
      "I-second",
    );
    const outcome = await billingRepository.applySubscriptionEvent(env, {
      provider: "paypal",
      providerEventId: "WH-second",
      type: "BILLING.SUBSCRIPTION.ACTIVATED",
      occurredAt: new Date().toISOString(),
      providerSubscriptionId: "I-second",
      providerCustomerId: "payer-id",
      providerProductId: null,
      providerPlanId: PLAN_ID,
      providerStatus: "ACTIVE",
      status: "active",
      interval: "month",
      currentPeriodEndsAt: "2099-02-01T00:00:00.000Z",
      scheduledChangeAt: null,
      cancelAtPeriodEnd: false,
      checkoutReference: checkout.reference,
    });

    expect(outcome).toBe("applied");
    expect(entitlement()).toBe(1);
  });

  it("resolves a reversed capture through the checkout reference it echoes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse());
    fetchMock.mockResolvedValueOnce(agreementResponse()).mockResolvedValueOnce(cancelledResponse());
    vi.stubGlobal("fetch", fetchMock);
    const { env, subscription } = environment();

    const response = await post(env, {
      id: "WH-reversal",
      event_type: "PAYMENT.CAPTURE.REVERSED",
      create_time: "2026-08-03T00:00:00.000Z",
      resource_type: "capture",
      resource: { id: "capture-1", custom_id: "checkout-ref" },
    });

    expect(response.status).toBe(200);
    expect(subscription()).toMatchObject({ status: "canceled", providerStatus: "REVERSED" });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("acknowledges a dispute that names no subscription without revoking anything", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse());
    vi.stubGlobal("fetch", fetchMock);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { env, subscription } = environment();

    const response = await post(env, {
      id: "WH-dispute",
      event_type: "CUSTOMER.DISPUTE.CREATED",
      create_time: "2026-08-04T00:00:00.000Z",
      resource_type: "dispute",
      resource: {
        id: "PP-D-1",
        disputed_transactions: [{ seller_transaction_id: "capture-1" }],
      },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ received: true });
    expect(subscription()).toMatchObject({ status: "active" });
    expect(JSON.stringify(logSpy.mock.calls)).toContain("dispute opened");
  });

  it("records the revocation through the billing repository", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse())
      .mockResolvedValueOnce(saleResponse());
    vi.stubGlobal("fetch", fetchMock);
    const { env } = environment();
    const billing = repository("unmatched");

    const response = await post(
      env,
      {
        id: "WH-refund-2",
        event_type: "PAYMENT.SALE.REFUNDED",
        create_time: "2026-08-02T00:00:00.000Z",
        resource: { id: "refund-2", sale_id: "sale-1", billing_agreement_id: SUBSCRIPTION_ID },
      },
      billing,
    );

    expect(response.status).toBe(200);
    expect(vi.mocked(billing.applySubscriptionEvent)).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        providerEventId: "WH-refund-2",
        type: "PAYMENT.SALE.REFUNDED",
        providerSubscriptionId: SUBSCRIPTION_ID,
        providerPlanId: PLAN_ID,
        providerStatus: "REFUNDED",
        status: "canceled",
        cancelAtPeriodEnd: false,
      }),
    );
  });

  it("revokes a subscription whose plan is no longer configured", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(verifiedResponse());
    fetchMock
      .mockResolvedValueOnce(saleResponse())
      .mockResolvedValueOnce(agreementResponse())
      .mockResolvedValueOnce(cancelledResponse());
    vi.stubGlobal("fetch", fetchMock);
    const { env, subscription, entitlement } = environment("P-retired");
    expect(entitlement()).toBe(1);

    const response = await post(env, {
      id: "WH-retired-refund",
      event_type: "PAYMENT.SALE.REFUNDED",
      create_time: "2026-08-02T00:00:00.000Z",
      resource_type: "refund",
      resource: { id: "refund-retired", sale_id: "sale-1", billing_agreement_id: SUBSCRIPTION_ID },
    });

    expect(response.status).toBe(200);
    expect(subscription()).toMatchObject({
      status: "canceled",
      providerStatus: "REFUNDED",
      interval: "month",
    });
    expect(entitlement()).toBe(0);
  });

  it("writes the terminal state through the repository for a plan that is not sellable", async () => {
    const { env, subscription, entitlement } = environment("P-retired");

    const outcome = await billingRepository.applySubscriptionEvent(env, {
      provider: "paypal",
      providerEventId: "WH-retired-revocation",
      type: "PAYMENT.CAPTURE.REVERSED",
      occurredAt: "2026-08-02T00:00:00.000Z",
      providerSubscriptionId: SUBSCRIPTION_ID,
      providerCustomerId: "payer-id",
      providerProductId: null,
      providerPlanId: "P-retired",
      providerStatus: "REVERSED",
      status: "canceled",
      interval: "month",
      currentPeriodEndsAt: "2026-08-02T00:00:00.000Z",
      scheduledChangeAt: null,
      cancelAtPeriodEnd: false,
      checkoutReference: null,
      revocation: true,
    });

    expect(outcome).toBe("applied");
    expect(subscription()).toMatchObject({
      status: "canceled",
      providerStatus: "REVERSED",
      interval: "month",
    });
    expect(entitlement()).toBe(0);
  });

  it("still rejects a normal subscription update whose plan is no longer configured", async () => {
    const { env, subscription } = environment("P-retired");

    const outcome = await billingRepository.applySubscriptionEvent(env, {
      provider: "paypal",
      providerEventId: "WH-retired-update",
      type: "BILLING.SUBSCRIPTION.UPDATED",
      occurredAt: "2026-08-02T00:00:00.000Z",
      providerSubscriptionId: SUBSCRIPTION_ID,
      providerCustomerId: "payer-id",
      providerProductId: null,
      providerPlanId: "P-retired",
      providerStatus: "ACTIVE",
      status: "active",
      interval: null,
      currentPeriodEndsAt: "2099-01-01T00:00:00.000Z",
      scheduledChangeAt: null,
      cancelAtPeriodEnd: false,
      checkoutReference: null,
    });

    expect(outcome).toBe("rejected_plan");
    expect(subscription()).toMatchObject({ status: "active" });
  });
});
