import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applySubscriptionEventAndRecord,
  BILLING_SUBSCRIPTION_EVENT,
  captureBillingEvent,
} from "../src/billing/posthog-billing";
import type { BillingRepository, BillingSubscriptionEvent } from "../src/db/billing";
import type { Bindings } from "../src/types";

const env = {
  DB: {} as D1Database,
  POSTHOG_HOST: "https://us.i.posthog.com",
  POSTHOG_PROJECT_TOKEN: "phc_test-project-token",
  POSTHOG_AI_ENVIRONMENT: "production",
  PAYPAL_PRO_MONTHLY_PLAN_ID: "P-PRO-MONTHLY",
} satisfies Bindings;

const event: BillingSubscriptionEvent = {
  provider: "paypal",
  providerEventId: "WH-1",
  type: "BILLING.SUBSCRIPTION.ACTIVATED",
  occurredAt: "2026-12-12T08:00:00.000Z",
  providerSubscriptionId: "I-SUBSCRIPTION",
  providerCustomerId: "PAYER-1",
  providerProductId: null,
  providerPlanId: "P-PRO-MONTHLY",
  providerStatus: "ACTIVE",
  status: "active",
  interval: null,
  currentPeriodEndsAt: "2027-01-12T08:00:00.000Z",
  scheduledChangeAt: null,
  cancelAtPeriodEnd: false,
  checkoutReference: "checkout-ref",
};

function okFetcher() {
  return vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
}

function capturedBatch(fetcher: ReturnType<typeof okFetcher>) {
  expect(fetcher).toHaveBeenCalledOnce();
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe("https://us.i.posthog.com/batch/");
  if (typeof init?.body !== "string") throw new Error("Expected a JSON request body.");
  return JSON.parse(init.body) as {
    api_key: string;
    batch: Array<{ event: string; timestamp: string; properties: Record<string, unknown> }>;
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("billing analytics", () => {
  it("records the plan change without tying it to a person", async () => {
    const fetcher = okFetcher();
    await captureBillingEvent(env, event, { fetcher, randomUuid: () => "random-id" });

    const body = capturedBatch(fetcher);
    expect(body.api_key).toBe("phc_test-project-token");
    expect(body.batch).toEqual([
      {
        event: BILLING_SUBSCRIPTION_EVENT,
        timestamp: "2026-12-12T08:00:00.000Z",
        properties: {
          distinct_id: "random-id",
          $process_person_profile: false,
          $geoip_disable: true,
          $ip: "0.0.0.0",
          provider: "paypal",
          provider_event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
          plan: "pro",
          interval: "month",
          status: "active",
          cancel_at_period_end: false,
          revocation: false,
        },
      },
    ]);
    // No provider ids, customer ids, or checkout references leave the Worker.
    for (const value of ["I-SUBSCRIPTION", "PAYER-1", "checkout-ref", "WH-1"]) {
      expect(JSON.stringify(body)).not.toContain(value);
    }
  });

  it("sends nothing outside production or without a token", async () => {
    for (const other of [
      { ...env, POSTHOG_AI_ENVIRONMENT: "preview" },
      { ...env, POSTHOG_PROJECT_TOKEN: undefined },
      { ...env, POSTHOG_HOST: "https://eu.i.posthog.com" },
    ]) {
      const fetcher = okFetcher();
      await captureBillingEvent(other, event, { fetcher });
      expect(fetcher).not.toHaveBeenCalled();
    }
  });

  it("never fails the webhook when PostHog does", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => {
      throw new Error("network down");
    });
    await expect(captureBillingEvent(env, event, { fetcher })).resolves.toBeUndefined();
  });

  it("records only changes that were applied", async () => {
    const fetcher = okFetcher();
    vi.stubGlobal("fetch", fetcher);
    const outcomes = ["applied", "duplicate_or_stale", "unmatched", "rejected_plan"] as const;
    for (const outcome of outcomes) {
      const repository = {
        applySubscriptionEvent: vi.fn(async () => outcome),
      } as unknown as BillingRepository;
      await expect(
        applySubscriptionEventAndRecord(repository, env, (work) => work, event),
      ).resolves.toBe(outcome);
    }
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
