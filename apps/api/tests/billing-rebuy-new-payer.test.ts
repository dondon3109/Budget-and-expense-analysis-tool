import type { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { billingRepository, type BillingSubscriptionSnapshot } from "../src/db/billing";
import type { Bindings } from "../src/types";
import { createD1TestDatabase } from "./helpers/d1-test-harness";

const TENANT_ID = "tenant-1";
const OLD_SUBSCRIPTION = "sub-old";
const NEW_SUBSCRIPTION = "sub-new";
const FAMILY_TENANT_ID = "family-1";
const databases: DatabaseSync[] = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

interface OldSubscription {
  provider: "paypal" | "dodo";
  status: string;
  periodEndsAt: string;
  cancelAtPeriodEnd?: boolean;
  revokedAt?: string | null;
}

/** A tenant linked to `payer-old` through one earlier subscription, plus an open checkout. */
function setup(old: OldSubscription, family = false) {
  const { binding, database } = createD1TestDatabase();
  databases.push(database);
  database.prepare("INSERT INTO tenants (id, kind, name) VALUES (?, 'user', 'One')").run(TENANT_ID);
  const planId = old.provider === "paypal" ? "P-pro-month" : "pdt_pro_month";
  const newPlanId =
    old.provider === "paypal"
      ? family
        ? "P-family-pro-month"
        : "P-pro-month"
      : family
        ? "pdt_family_pro_month"
        : "pdt_pro_month";
  database
    .prepare(
      `INSERT INTO billing_customers (tenant_id, provider, provider_customer_id)
       VALUES (?, ?, 'payer-old')`,
    )
    .run(TENANT_ID, old.provider);
  database
    .prepare(
      `INSERT INTO billing_subscriptions (
         provider, provider_subscription_id, tenant_id, provider_customer_id, provider_plan_id,
         plan, provider_status, status, interval, current_period_ends_at, cancel_at_period_end,
         last_provider_occurred_at, last_provider_event_id, revoked_at
       ) VALUES (?, ?, ?, 'payer-old', ?, 'pro', ?, ?, 'month', ?, ?,
                 '2026-08-01T00:00:00.000Z', 'event-1', ?)`,
    )
    .run(
      old.provider,
      OLD_SUBSCRIPTION,
      TENANT_ID,
      planId,
      old.status,
      old.status,
      old.periodEndsAt,
      old.cancelAtPeriodEnd ? 1 : 0,
      old.revokedAt ?? null,
    );
  database
    .prepare(
      `INSERT INTO billing_checkout_references (
         id, tenant_id, provider, plan, interval, provider_plan_id, family_tenant_id,
         provider_subscription_id, expires_at, created_at
       ) VALUES ('checkout-new', ?, ?, ?, 'month', ?, ?, ?, '2099-01-01T00:00:00.000Z',
                 '2026-11-01T00:00:00.000Z')`,
    )
    .run(
      TENANT_ID,
      old.provider,
      family ? "family_pro" : "pro",
      newPlanId,
      family ? FAMILY_TENANT_ID : null,
      NEW_SUBSCRIPTION,
    );
  const env = {
    DB: binding,
    PAYPAL_PRO_MONTHLY_PLAN_ID: "P-pro-month",
    PAYPAL_FAMILY_PRO_MONTHLY_PLAN_ID: "P-family-pro-month",
    DODO_PRO_MONTHLY_PRODUCT_ID: "pdt_pro_month",
    DODO_FAMILY_PRO_MONTHLY_PRODUCT_ID: "pdt_family_pro_month",
  } as Bindings;
  const snapshot = (
    overrides: Partial<BillingSubscriptionSnapshot> = {},
  ): BillingSubscriptionSnapshot => ({
    provider: old.provider,
    providerUpdateId: "update-new",
    occurredAt: "2026-12-01T00:00:00.000Z",
    providerSubscriptionId: NEW_SUBSCRIPTION,
    providerCustomerId: "payer-new",
    providerProductId: null,
    providerPlanId: newPlanId,
    providerStatus: "active",
    status: "active",
    interval: "month",
    currentPeriodEndsAt: "2099-01-01T00:00:00.000Z",
    scheduledChangeAt: null,
    cancelAtPeriodEnd: false,
    checkoutReference: "checkout-new",
    ...overrides,
  });
  const link = () =>
    database
      .prepare(
        "SELECT provider_customer_id AS id FROM billing_customers WHERE tenant_id = ? AND provider = ?",
      )
      .get(TENANT_ID, old.provider) as { id: string } | undefined;
  const subscription = (id: string) =>
    database
      .prepare(
        `SELECT tenant_id AS tenantId, provider_customer_id AS customerId, status,
                family_tenant_id AS familyTenantId, revoked_at AS revokedAt
         FROM billing_subscriptions WHERE provider_subscription_id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
  return { env, database, snapshot, link, subscription };
}

const ENDED = { status: "canceled", periodEndsAt: "2026-10-01T00:00:00.000Z" };
const REVOKED = {
  status: "canceled",
  periodEndsAt: "2099-01-01T00:00:00.000Z",
  revokedAt: "2026-10-15T00:00:00.000Z",
};

describe("buying again with a different payer", () => {
  it.each(["paypal", "dodo"] as const)(
    "grants a %s rebuy after a cancellation that ended",
    async (provider) => {
      const { env, snapshot, link, subscription } = setup({ provider, ...ENDED });

      await expect(billingRepository.applySubscriptionSnapshot(env, snapshot())).resolves.toBe(
        "applied",
      );
      expect(link()?.id).toBe("payer-new");
      expect(subscription(NEW_SUBSCRIPTION)).toMatchObject({
        tenantId: TENANT_ID,
        customerId: "payer-new",
        status: "active",
      });
    },
  );

  it.each(["paypal", "dodo"] as const)(
    "grants a %s rebuy after a refund revoked the old plan",
    async (provider) => {
      const { env, snapshot, link, subscription } = setup({ provider, ...REVOKED });

      await expect(billingRepository.applySubscriptionSnapshot(env, snapshot())).resolves.toBe(
        "applied",
      );
      expect(link()?.id).toBe("payer-new");
      expect(subscription(NEW_SUBSCRIPTION)).toMatchObject({ status: "active" });
    },
  );

  it("grants a family rebuy with a different payer once the old plan ended", async () => {
    const { env, snapshot, link, subscription } = setup({ provider: "paypal", ...ENDED }, true);

    await expect(billingRepository.applySubscriptionSnapshot(env, snapshot())).resolves.toBe(
      "applied",
    );
    expect(link()?.id).toBe("payer-new");
    expect(subscription(NEW_SUBSCRIPTION)).toMatchObject({
      tenantId: TENANT_ID,
      familyTenantId: FAMILY_TENANT_ID,
      status: "active",
    });
  });

  it.each([
    ["renewing", { status: "active", periodEndsAt: "2099-01-01T00:00:00.000Z" }],
    [
      "canceled inside its paid period",
      { status: "canceled", periodEndsAt: "2099-01-01T00:00:00.000Z", cancelAtPeriodEnd: true },
    ],
  ])("rejects a different payer while the old plan is %s", async (_label, old) => {
    for (const family of [false, true]) {
      const { env, snapshot, link, subscription } = setup({ provider: "paypal", ...old }, family);

      await expect(
        billingRepository.applySubscriptionSnapshot(env, snapshot()),
      ).rejects.toMatchObject({ code: "invalid_webhook_ownership", status: 409 });
      expect(link()?.id).toBe("payer-old");
      expect(subscription(NEW_SUBSCRIPTION)).toBeUndefined();
    }
  });

  it("rejects an event for an existing subscription from a different payer", async () => {
    const { env, snapshot, link, subscription } = setup({ provider: "paypal", ...ENDED });

    await expect(
      billingRepository.applySubscriptionSnapshot(
        env,
        snapshot({ providerSubscriptionId: OLD_SUBSCRIPTION, checkoutReference: null }),
      ),
    ).rejects.toMatchObject({ code: "invalid_webhook_ownership", status: 409 });
    expect(link()?.id).toBe("payer-old");
    expect(subscription(OLD_SUBSCRIPTION)).toMatchObject({ customerId: "payer-old" });
  });

  it("still applies a late refund of the old subscription after the re-link", async () => {
    const { env, snapshot, link, subscription } = setup({ provider: "paypal", ...ENDED });
    await billingRepository.applySubscriptionSnapshot(env, snapshot());

    await expect(
      billingRepository.applySubscriptionSnapshot(
        env,
        snapshot({
          providerSubscriptionId: OLD_SUBSCRIPTION,
          providerCustomerId: "payer-old",
          providerPlanId: "P-pro-month",
          providerUpdateId: "refund-old",
          providerStatus: "REFUNDED",
          status: "canceled",
          checkoutReference: null,
          revocation: true,
        }),
      ),
    ).resolves.toBe("applied");
    expect(link()?.id).toBe("payer-new");
    expect(subscription(OLD_SUBSCRIPTION)?.revokedAt).toBe("2026-12-01T00:00:00.000Z");
    expect(subscription(NEW_SUBSCRIPTION)).toMatchObject({ status: "active", revokedAt: null });
  });
});

const OTHER_TENANT_ID = "tenant-a";
const OTHER_SUBSCRIPTION = "sub-other";

/** Links `payer-shared` to another tenant that has a live subscription with that payer. */
function linkPayerToOtherTenant(database: DatabaseSync, provider: "paypal" | "dodo") {
  database
    .prepare("INSERT INTO tenants (id, kind, name) VALUES (?, 'user', 'Other')")
    .run(OTHER_TENANT_ID);
  database
    .prepare(
      `INSERT INTO billing_customers (tenant_id, provider, provider_customer_id)
       VALUES (?, ?, 'payer-shared')`,
    )
    .run(OTHER_TENANT_ID, provider);
  database
    .prepare(
      `INSERT INTO billing_subscriptions (
         provider, provider_subscription_id, tenant_id, provider_customer_id, provider_plan_id,
         plan, provider_status, status, interval, current_period_ends_at, cancel_at_period_end,
         last_provider_occurred_at, last_provider_event_id
       ) VALUES (?, ?, ?, 'payer-shared', ?, 'pro', 'active', 'active', 'month',
                 '2099-01-01T00:00:00.000Z', 0, '2026-08-01T00:00:00.000Z', 'event-1')`,
    )
    .run(
      provider,
      OTHER_SUBSCRIPTION,
      OTHER_TENANT_ID,
      provider === "paypal" ? "P-pro-month" : "pdt_pro_month",
    );
  return () =>
    database
      .prepare(
        "SELECT provider_customer_id AS id FROM billing_customers WHERE tenant_id = ? AND provider = ?",
      )
      .get(OTHER_TENANT_ID, provider) as { id: string } | undefined;
}

describe("a payer shared by two accounts", () => {
  it.each(["paypal", "dodo"] as const)(
    "applies a %s purchase for a second account and keeps the first account's link",
    async (provider) => {
      const { env, database, snapshot, link, subscription } = setup({ provider, ...ENDED });
      const otherLink = linkPayerToOtherTenant(database, provider);

      await expect(
        billingRepository.applySubscriptionSnapshot(
          env,
          snapshot({ providerCustomerId: "payer-shared" }),
        ),
      ).resolves.toBe("applied");
      expect(link()?.id).toBe("payer-shared");
      expect(subscription(NEW_SUBSCRIPTION)).toMatchObject({
        tenantId: TENANT_ID,
        customerId: "payer-shared",
        status: "active",
      });
      expect(otherLink()?.id).toBe("payer-shared");
      expect(subscription(OTHER_SUBSCRIPTION)).toMatchObject({
        tenantId: OTHER_TENANT_ID,
        customerId: "payer-shared",
        status: "active",
      });
    },
  );

  it("links a shared payer to an account buying for the first time", async () => {
    const { env, database, snapshot, link, subscription } = setup({
      provider: "paypal",
      ...ENDED,
    });
    database.prepare("DELETE FROM billing_customers WHERE tenant_id = ?").run(TENANT_ID);
    const otherLink = linkPayerToOtherTenant(database, "paypal");

    await expect(
      billingRepository.applySubscriptionSnapshot(
        env,
        snapshot({ providerCustomerId: "payer-shared" }),
      ),
    ).resolves.toBe("applied");
    expect(link()?.id).toBe("payer-shared");
    expect(subscription(NEW_SUBSCRIPTION)).toMatchObject({ tenantId: TENANT_ID });
    expect(otherLink()?.id).toBe("payer-shared");
  });

  it("keeps later events for the first account's subscription on that account", async () => {
    const { env, database, snapshot, subscription } = setup({ provider: "paypal", ...ENDED });
    linkPayerToOtherTenant(database, "paypal");
    await billingRepository.applySubscriptionSnapshot(
      env,
      snapshot({ providerCustomerId: "payer-shared" }),
    );

    await expect(
      billingRepository.applySubscriptionSnapshot(
        env,
        snapshot({
          providerSubscriptionId: OTHER_SUBSCRIPTION,
          providerCustomerId: "payer-shared",
          providerPlanId: "P-pro-month",
          providerUpdateId: "renewal-other",
          checkoutReference: null,
        }),
      ),
    ).resolves.toBe("applied");
    expect(subscription(OTHER_SUBSCRIPTION)).toMatchObject({
      tenantId: OTHER_TENANT_ID,
      status: "active",
    });
    expect(subscription(NEW_SUBSCRIPTION)).toMatchObject({ tenantId: TENANT_ID });
  });
});
