import { afterEach, describe, expect, it, vi } from "vitest";

import { clearPayPalAccessTokenCacheForTesting } from "../src/billing/paypal";
import { retryRevokedSubscriptionCancels } from "../src/billing/scheduled-reconciliation";
import { billingRepository } from "../src/db/billing";
import type { Bindings } from "../src/types";
import { createD1TestDatabase } from "./helpers/d1-test-harness";

type Row = [provider: "paypal" | "dodo", id: string, providerStatus: string, revoked: boolean];

function environment(rows: Row[]) {
  const { binding, database } = createD1TestDatabase();
  database.prepare("INSERT INTO tenants (id, kind, name) VALUES ('tenant-1', 'user', 'One')").run();
  rows.forEach(([provider, id, providerStatus, revoked], index) => {
    database
      .prepare(
        `INSERT INTO billing_subscriptions (
           provider, provider_subscription_id, tenant_id, provider_plan_id, provider_status,
           status, current_period_ends_at, last_provider_occurred_at, revoked_at, updated_at
         ) VALUES (?, ?, 'tenant-1', 'plan', ?, ?, '2026-08-02T00:00:00.000Z',
                   '2026-08-02T00:00:00.000Z', ?, ?)`,
      )
      .run(
        provider,
        id,
        providerStatus,
        revoked ? "canceled" : "active",
        revoked ? "2026-08-02T00:00:00.000Z" : null,
        // Distinct timestamps keep the least-recently-checked order deterministic.
        `2026-08-02 00:00:0${index}`,
      );
  });
  const env: Bindings = {
    DB: binding,
    PAYPAL_ENVIRONMENT: "sandbox",
    PAYPAL_CLIENT_ID: "client-id",
    PAYPAL_CLIENT_SECRET: "client-secret",
    DODO_PAYMENTS_ENVIRONMENT: "test_mode",
    DODO_PAYMENTS_API_KEY: "dodo-api-key",
  };
  const confirmed = () =>
    Object.fromEntries(
      (
        database
          .prepare(
            `SELECT provider_subscription_id AS id, provider_cancel_confirmed_at AS confirmedAt
             FROM billing_subscriptions`,
          )
          .all() as { id: string; confirmedAt: string | null }[]
      ).map((row) => [row.id, row.confirmedAt !== null]),
    );
  return { env, confirmed };
}

/** PayPal agreements and Dodo subscriptions by id, with the status each reports. */
function stubProviders(states: Record<string, string>, failingCancels: string[] = []) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path === "/v1/oauth2/token") {
      return Response.json({ access_token: "access-token", expires_in: 3_600 });
    }
    const id = path.split("/").find((part) => part in states);
    if (!id) return new Response("not found", { status: 404 });
    const cancel = path.endsWith("/cancel") || init?.method === "PATCH";
    if (cancel) {
      return failingCancels.includes(id)
        ? new Response("unavailable", { status: 500 })
        : new Response(null, { status: 204 });
    }
    return path.startsWith("/v1/")
      ? Response.json({ id, status: states[id], plan_id: "plan" })
      : Response.json({ subscription_id: id, status: states[id], product_id: "plan" });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function cancelledIds(fetchMock: ReturnType<typeof stubProviders>) {
  return fetchMock.mock.calls
    .filter(([input, init]) => String(input).endsWith("/cancel") || init?.method === "PATCH")
    .map(([input]) =>
      String(input)
        .replace(/\/cancel$/, "")
        .split("/")
        .at(-1),
    );
}

afterEach(() => {
  clearPayPalAccessTokenCacheForTesting();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("daily provider cancel retry for revoked subscriptions", () => {
  it("cancels revoked subscriptions still active at the provider and confirms ended ones", async () => {
    const { env, confirmed } = environment([
      ["paypal", "I-refunded", "REFUNDED", true],
      ["paypal", "I-reversed", "REVERSED", true],
      ["dodo", "sub_lost", "dispute_lost", true],
      ["dodo", "sub_ended", "refunded", true],
      // An opened dispute revoked under the old rule never owes a cancel.
      ["paypal", "I-disputed", "DISPUTED", true],
      ["dodo", "sub_disputed", "disputed", true],
      ["paypal", "I-live", "ACTIVE", false],
    ]);
    const fetchMock = stubProviders({
      "I-refunded": "ACTIVE",
      "I-reversed": "CANCELLED",
      sub_lost: "active",
      sub_ended: "cancelled",
      "I-disputed": "ACTIVE",
      sub_disputed: "active",
      "I-live": "ACTIVE",
    });

    const result = await retryRevokedSubscriptionCancels(billingRepository, env, 25);

    expect(result).toEqual({ checked: 4, cancelled: 2, alreadyEnded: 2, failed: 0 });
    expect(cancelledIds(fetchMock)).toEqual(["I-refunded", "sub_lost"]);
    expect(confirmed()).toEqual({
      "I-refunded": true,
      "I-reversed": true,
      sub_lost: true,
      sub_ended: true,
      "I-disputed": false,
      sub_disputed: false,
      "I-live": false,
    });

    // A confirmed row is not read again.
    fetchMock.mockClear();
    expect(await retryRevokedSubscriptionCancels(billingRepository, env, 25)).toEqual({
      checked: 0,
      cancelled: 0,
      alreadyEnded: 0,
      failed: 0,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("logs a cancel that still fails, keeps it owed, and tries other rows first next time", async () => {
    const { env, confirmed } = environment([
      ["paypal", "I-stuck", "REFUNDED", true],
      ["paypal", "I-next", "REFUNDED", true],
    ]);
    stubProviders({ "I-stuck": "ACTIVE", "I-next": "ACTIVE" }, ["I-stuck"]);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const first = await retryRevokedSubscriptionCancels(billingRepository, env, 1);
    expect(first).toEqual({ checked: 1, cancelled: 0, alreadyEnded: 0, failed: 1 });
    expect(JSON.parse(String(errorSpy.mock.calls[0]?.[0]))).toMatchObject({
      message: "Revoked subscription could not be cancelled at the provider",
      provider: "paypal",
      subscriptionId: "I-stuck",
      errorCode: "billing_provider_error",
    });
    expect(confirmed()).toEqual({ "I-stuck": false, "I-next": false });

    // The failed row moved to the back, so a bounded run still reaches the next one.
    const second = await retryRevokedSubscriptionCancels(billingRepository, env, 1);
    expect(second).toEqual({ checked: 1, cancelled: 1, alreadyEnded: 0, failed: 0 });
    expect(confirmed()).toEqual({ "I-stuck": false, "I-next": true });
  });
});
