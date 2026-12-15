import { describe, expect, it } from "vitest";

import { PAYPAL_PLANS } from "./paypal-plans.mjs";
import { setupPayPalLive } from "./setup-paypal-live.mjs";

const eventTypes = [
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
];

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function queuedFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    const response = responses.shift();
    if (!response) throw new Error("Unexpected request");
    return response;
  };
  return { calls, fetchImpl };
}

/** OAuth, an empty catalog, then a new product and every plan created in catalog order. */
function createResponses() {
  return [
    json({ access_token: "live-access-token" }),
    json({ products: [], total_pages: 1 }),
    json({ id: "PROD-1" }, 201),
    json({ plans: [], total_pages: 1 }),
    ...PAYPAL_PLANS.map((entry) => json({ id: `P-${entry.variable}` }, 201)),
  ];
}

describe("setupPayPalLive", () => {
  it("creates a webhook with the exact subscription event set", async () => {
    const webhookUrl = "https://api.zoption.site/api/billing/paypal/webhook";
    const { calls, fetchImpl } = queuedFetch([
      ...createResponses(),
      json({ webhooks: [] }),
      json({ id: "WH-LIVE" }, 201),
    ]);

    await expect(
      setupPayPalLive({
        env: {
          PAYPAL_CLIENT_ID: "live-client-id",
          PAYPAL_CLIENT_SECRET: "live-client-secret",
        },
        fetchImpl,
        apply: true,
        webhookUrls: [webhookUrl],
      }),
    ).resolves.toMatchObject({
      mode: "apply",
      plans: { PAYPAL_FAMILY_PRO_ANNUAL_PLAN_ID: "P-PAYPAL_FAMILY_PRO_ANNUAL_PLAN_ID" },
      webhooks: { [webhookUrl]: { id: "WH-LIVE", action: "create" } },
    });

    const createWebhook = calls.find(
      (call) => call.url.endsWith("/v1/notifications/webhooks") && call.init.method === "POST",
    );
    expect(JSON.parse(createWebhook.init.body)).toEqual({
      url: webhookUrl,
      event_types: eventTypes.map((name) => ({ name })),
    });
    expect(calls.every((call) => call.url.startsWith("https://api-m.paypal.com/"))).toBe(true);
  });

  it("replaces the event set of a webhook that predates the reversal events", async () => {
    const webhookUrl =
      "https://budget-expense-api-preview.dondon3109.workers.dev/api/billing/paypal/webhook";
    const { calls, fetchImpl } = queuedFetch([
      ...createResponses(),
      json({
        webhooks: [
          {
            id: "WH-LIVE",
            url: webhookUrl,
            event_types: eventTypes.slice(0, 7).map((name) => ({ name })),
          },
        ],
      }),
      new Response(null, { status: 204 }),
    ]);

    await expect(
      setupPayPalLive({
        env: {
          PAYPAL_CLIENT_ID: "live-client-id",
          PAYPAL_CLIENT_SECRET: "live-client-secret",
        },
        fetchImpl,
        apply: true,
        webhookUrls: [webhookUrl],
      }),
    ).resolves.toMatchObject({
      mode: "apply",
      webhooks: { [webhookUrl]: { id: "WH-LIVE", action: "update" } },
    });

    const update = calls.find((call) => call.init.method === "PATCH");
    expect(update.url).toBe("https://api-m.paypal.com/v1/notifications/webhooks/WH-LIVE");
    expect(JSON.parse(update.init.body)).toEqual([
      { op: "replace", path: "/event_types", value: eventTypes.map((name) => ({ name })) },
    ]);
    expect(
      calls.some(
        (call) => call.init.method === "POST" && call.url.endsWith("/v1/notifications/webhooks"),
      ),
    ).toBe(false);
  });
});
