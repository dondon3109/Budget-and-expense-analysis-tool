import {
  latestDueSubscriptionBillingDate,
  manilaDate,
  monthlySubscriptionCost,
  isCurrency,
  normalizeSignedAmount,
  subscriptionBillingDateForMonth,
  type Currency,
  type SubscriptionBillingCycle,
  type SubscriptionInput,
  type SubscriptionMonthSummary,
  type SubscriptionRenewalReason,
  type SubscriptionRecord,
  type SubscriptionStatusUpdate,
  type SubscriptionUpdate,
} from "@zoption/shared";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { accounts, categories, subscriptions } from "../../../../db/schema";
import {
  categoryRequiresPlanError,
  isCategoryPlanAvailable,
  readTier,
} from "../billing/entitlements";
import { HttpError } from "../errors";
import type { Bindings } from "../types";
import { loadWorkspaceCurrency } from "./workspace-settings";

/** A CHECK-free text column, so narrow on read; PHP is what a row meant before currencies. */
function storedCurrency(value: string): Currency {
  return isCurrency(value) ? value : "PHP";
}

export interface SubscriptionRepository {
  list(env: Bindings, tenantId: string, month: string): Promise<SubscriptionMonthSummary>;
  create(env: Bindings, tenantId: string, input: SubscriptionInput): Promise<SubscriptionRecord>;
  update(
    env: Bindings,
    tenantId: string,
    id: string,
    input: SubscriptionUpdate,
  ): Promise<SubscriptionRecord>;
  setStatus(
    env: Bindings,
    tenantId: string,
    id: string,
    input: SubscriptionStatusUpdate,
  ): Promise<SubscriptionRecord>;
  remove(env: Bindings, tenantId: string, id: string): Promise<void>;
  /** Every tenant's due renewals for the sweep, or one tenant's when `tenantId` is given. */
  listDueRenewals(
    env: Bindings,
    dueDate: string,
    limit: number,
    tenantId?: string,
  ): Promise<DueSubscriptionRenewal[]>;
  postRenewalCharge(
    env: Bindings,
    renewal: DueSubscriptionRenewal,
    nextBillingDate: string,
  ): Promise<boolean>;
  advanceRenewalSchedule(
    env: Bindings,
    renewal: DueSubscriptionRenewal,
    nextBillingDate: string,
  ): Promise<boolean>;
  markRenewalBlocked(
    env: Bindings,
    renewal: DueSubscriptionRenewal,
    reason: SubscriptionRenewalReason,
  ): Promise<void>;
  createRenewalNotification(
    env: Bindings,
    notice: SubscriptionRenewalNotification,
  ): Promise<boolean>;
  claimRenewalNotification(
    env: Bindings,
    id: string,
  ): Promise<SubscriptionRenewalNotification | null>;
  claimPendingRenewalNotifications(
    env: Bindings,
    limit: number,
  ): Promise<SubscriptionRenewalNotification[]>;
  finishRenewalNotification(
    env: Bindings,
    id: string,
    /** `skipped` is final like `sent`: the notice is for a test account and never goes out. */
    status: "sent" | "failed" | "skipped",
    errorCode: string | null,
  ): Promise<void>;
}

interface LinkedSubscriptionCharge {
  id: string;
  tenantId: string;
  accountId: string;
  categoryId: string;
  date: string;
  description: string;
  amountMinor: number;
  currency: Currency;
  kind: "expense";
  sourceKind: "manual";
  subscriptionId: string;
}

function buildLinkedSubscriptionCharge(args: {
  tenantId: string;
  subscriptionId: string;
  accountId: string;
  categoryId: string;
  name: string;
  amountMinor: number;
  currency: Currency;
  nextBillingDate: string;
}): LinkedSubscriptionCharge {
  return {
    id: crypto.randomUUID(),
    tenantId: args.tenantId,
    accountId: args.accountId,
    categoryId: args.categoryId,
    date: args.nextBillingDate,
    description: args.name,
    amountMinor: normalizeSignedAmount(args.amountMinor, "expense"),
    currency: args.currency,
    kind: "expense",
    sourceKind: "manual",
    subscriptionId: args.subscriptionId,
  };
}

function insertLinkedChargeStatement(env: Bindings, charge: LinkedSubscriptionCharge) {
  return env.DB.prepare(
    `INSERT INTO transactions (id, tenant_id, account_id, category_id, date, description, amount_minor, currency, kind, source_kind, subscription_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'expense', 'manual', ?)`,
  ).bind(
    charge.id,
    charge.tenantId,
    charge.accountId,
    charge.categoryId,
    charge.date,
    charge.description,
    charge.amountMinor,
    charge.currency,
    charge.subscriptionId,
  );
}

function updateLinkedChargeStatement(
  env: Bindings,
  tenantId: string,
  subscriptionId: string,
  input: {
    accountId: string;
    categoryId: string;
    name: string;
    amountMinor: number;
    currency: Currency;
    nextBillingDate: string;
  },
) {
  return env.DB.prepare(
    `UPDATE transactions SET account_id = ?, category_id = ?, date = ?, description = ?, amount_minor = ?, currency = ?, kind = 'expense', updated_at = datetime('now') WHERE tenant_id = ? AND subscription_id = ?`,
  ).bind(
    input.accountId,
    input.categoryId,
    input.nextBillingDate,
    input.name,
    normalizeSignedAmount(input.amountMinor, "expense"),
    input.currency,
    tenantId,
    subscriptionId,
  );
}

async function findLinkedChargeId(
  env: Bindings,
  tenantId: string,
  subscriptionId: string,
): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT id FROM transactions WHERE tenant_id = ? AND subscription_id = ? LIMIT 1",
  )
    .bind(tenantId, subscriptionId)
    .first<{ id: string }>();
  return row?.id ?? null;
}

async function validateCategory(env: Bindings, tenantId: string, categoryId: string) {
  const db = drizzle(env.DB);
  const [category] = await db
    .select({
      kind: categories.kind,
      archived: categories.archived,
      requiredPlan: categories.requiredPlan,
    })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.tenantId, tenantId)))
    .limit(1);

  if (!category || category.archived || category.kind !== "expense") {
    throw new HttpError(400, "invalid_subscription_category", "Choose an active expense category.");
  }
  if (!isCategoryPlanAvailable(category.requiredPlan, await readTier(env, tenantId))) {
    throw categoryRequiresPlanError();
  }
}

async function validateAccount(env: Bindings, tenantId: string, accountId: string) {
  const db = drizzle(env.DB);
  const [account] = await db
    .select({ id: accounts.id, archived: accounts.archived })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.tenantId, tenantId)))
    .limit(1);

  if (!account || account.archived) {
    throw new HttpError(400, "invalid_account", "Choose an active account.");
  }
}

async function findSubscription(
  env: Bindings,
  tenantId: string,
  id: string,
): Promise<SubscriptionRecord | null> {
  const db = drizzle(env.DB);
  const [row] = await db
    .select({
      id: subscriptions.id,
      name: subscriptions.name,
      amountMinor: subscriptions.amountMinor,
      currency: subscriptions.currency,
      billingCycle: subscriptions.billingCycle,
      nextBillingDate: subscriptions.nextBillingDate,
      status: subscriptions.status,
      renewalBlockedReason: subscriptions.renewalBlockedReason,
      categoryId: categories.id,
      categoryName: categories.name,
      categoryColor: categories.color,
      accountId: accounts.id,
      accountName: accounts.name,
    })
    .from(subscriptions)
    .innerJoin(
      categories,
      and(eq(subscriptions.categoryId, categories.id), eq(categories.tenantId, tenantId)),
    )
    .leftJoin(
      accounts,
      and(eq(subscriptions.accountId, accounts.id), eq(accounts.tenantId, tenantId)),
    )
    .where(and(eq(subscriptions.id, id), eq(subscriptions.tenantId, tenantId)))
    .limit(1);

  return row
    ? {
        ...row,
        currency: storedCurrency(row.currency),
        accountId: row.accountId ?? null,
        accountName: row.accountName ?? null,
      }
    : null;
}

export interface DueSubscriptionRenewal {
  id: string;
  tenantId: string;
  accountId: string;
  accountName: string;
  categoryId: string;
  name: string;
  billingCycle: SubscriptionBillingCycle;
  amountMinor: number;
  currency: Currency;
  nextBillingDate: string;
  /** The linked account's balance in the subscription's currency, the one the charge posts in. */
  balanceMinor: number;
  /** True when the paying account was removed, so the cycle cannot be charged at all. */
  accountArchived: boolean;
  /** True when the due date already has a charge, leaving only the roll forward to do. */
  charged: boolean;
}

export interface SubscriptionRenewalNotification {
  id: string;
  tenantId: string;
  subscriptionId: string;
  dueDate: string;
  subscriptionName: string;
  amountMinor: number;
  /** The subscription's billing currency when queued; notices queued by an older Worker fall back to the plan's. */
  currency: Currency;
  accountName: string | null;
  reason: SubscriptionRenewalReason;
}

const NOTIFICATION_ATTEMPT_LIMIT = 48;

function notificationLease(): string {
  return new Date(Date.now() + 10 * 60 * 1_000).toISOString();
}

/**
 * Moves the schedule forward only while the row still matches the due date the sweep read, so a
 * concurrent edit in the subscription editor cannot be rolled back by a scheduled charge.
 */
function advanceScheduleStatement(
  env: Bindings,
  renewal: DueSubscriptionRenewal,
  nextBillingDate: string,
) {
  return env.DB.prepare(
    `UPDATE subscriptions
     SET next_billing_date = ?, last_charged_date = ?, renewal_blocked_reason = NULL,
         updated_at = datetime('now')
     WHERE id = ? AND tenant_id = ? AND status = 'active' AND next_billing_date = ?`,
  ).bind(
    nextBillingDate,
    renewal.nextBillingDate,
    renewal.id,
    renewal.tenantId,
    renewal.nextBillingDate,
  );
}

/**
 * Releases charges whose cycle has already been billed. A linked charge only ever means "the
 * upcoming charge", so later edits keep rewriting the current one instead of past history.
 */
function releaseSettledChargesStatement(env: Bindings, renewal: DueSubscriptionRenewal) {
  return env.DB.prepare(
    `UPDATE transactions SET subscription_id = NULL, updated_at = datetime('now')
     WHERE tenant_id = ? AND subscription_id = ?
       AND date < (SELECT next_billing_date FROM subscriptions WHERE id = ? AND tenant_id = ?)`,
  ).bind(renewal.tenantId, renewal.id, renewal.id, renewal.tenantId);
}

async function findRenewalNotification(
  env: Bindings,
  id: string,
): Promise<SubscriptionRenewalNotification | null> {
  const row = await env.DB.prepare(
    `SELECT n.id, n.tenant_id AS tenantId, n.subscription_id AS subscriptionId,
            n.due_date AS dueDate, n.subscription_name AS subscriptionName,
            n.amount_minor AS amountMinor, COALESCE(n.currency, s.currency, 'PHP') AS currency,
            n.account_name AS accountName, n.reason
     FROM subscription_renewal_notifications n
     LEFT JOIN subscriptions s ON s.id = n.subscription_id AND s.tenant_id = n.tenant_id
     WHERE n.id = ?`,
  )
    .bind(id)
    .first<Omit<SubscriptionRenewalNotification, "currency"> & { currency: string }>();
  return row ? { ...row, currency: storedCurrency(row.currency) } : null;
}

export const subscriptionRepository: SubscriptionRepository = {
  async list(env, tenantId, month) {
    const db = drizzle(env.DB);
    const workspaceCurrency = await loadWorkspaceCurrency(env, tenantId);
    const rows = await db
      .select({
        id: subscriptions.id,
        name: subscriptions.name,
        amountMinor: subscriptions.amountMinor,
        currency: subscriptions.currency,
        billingCycle: subscriptions.billingCycle,
        nextBillingDate: subscriptions.nextBillingDate,
        status: subscriptions.status,
        renewalBlockedReason: subscriptions.renewalBlockedReason,
        categoryId: categories.id,
        categoryName: categories.name,
        categoryColor: categories.color,
        accountId: accounts.id,
        accountName: accounts.name,
      })
      .from(subscriptions)
      .innerJoin(
        categories,
        and(eq(subscriptions.categoryId, categories.id), eq(categories.tenantId, tenantId)),
      )
      .leftJoin(
        accounts,
        and(eq(subscriptions.accountId, accounts.id), eq(accounts.tenantId, tenantId)),
      )
      .where(eq(subscriptions.tenantId, tenantId))
      .orderBy(asc(subscriptions.name), asc(subscriptions.id));

    const items = rows
      .map((row) => {
        const monthlyCostMinor = monthlySubscriptionCost(row.amountMinor, row.billingCycle);
        return {
          ...row,
          currency: storedCurrency(row.currency),
          billingDate: subscriptionBillingDateForMonth(
            row.nextBillingDate,
            row.billingCycle,
            month,
          ),
          monthlyCostMinor,
        };
      })
      .sort((left, right) => {
        if (left.status !== right.status) return left.status === "active" ? -1 : 1;
        return left.name.localeCompare(right.name, "en", { sensitivity: "base" });
      });

    return {
      month,
      currency: workspaceCurrency,
      totalMonthlyCostMinor: items.reduce(
        (total, item) =>
          total +
          (item.status === "active" && item.currency === workspaceCurrency
            ? item.monthlyCostMinor
            : 0),
        0,
      ),
      items,
    };
  },

  async create(env, tenantId, input) {
    await validateCategory(env, tenantId, input.categoryId);
    await validateAccount(env, tenantId, input.accountId);
    const currency = input.currency ?? (await loadWorkspaceCurrency(env, tenantId));
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO subscriptions (id, tenant_id, account_id, category_id, name, amount_minor, currency, billing_cycle, next_billing_date, last_charged_date, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      ).bind(
        id,
        tenantId,
        input.accountId,
        input.categoryId,
        input.name,
        input.amountMinor,
        currency,
        input.billingCycle,
        input.nextBillingDate,
        input.nextBillingDate,
      ),
      insertLinkedChargeStatement(
        env,
        buildLinkedSubscriptionCharge({
          tenantId,
          subscriptionId: id,
          accountId: input.accountId,
          categoryId: input.categoryId,
          name: input.name,
          amountMinor: input.amountMinor,
          currency,
          nextBillingDate: input.nextBillingDate,
        }),
      ),
    ]);

    const created = await findSubscription(env, tenantId, id);
    if (!created) throw new Error("Created subscription could not be read back.");
    return created;
  },

  async setStatus(env, tenantId, id, input) {
    const existing = await findSubscription(env, tenantId, id);
    if (!existing) {
      throw new HttpError(404, "subscription_not_found", "Subscription not found.");
    }

    // Reactivating does not bill the cycles that passed while canceled. The schedule jumps to
    // the latest billing date already due, so the renewal sweep charges that one cycle only, and
    // a block recorded against a skipped cycle no longer applies.
    const nextBillingDate =
      existing.status === "canceled" && input.status === "active"
        ? latestDueSubscriptionBillingDate(
            existing.nextBillingDate,
            existing.billingCycle,
            manilaDate(),
          )
        : existing.nextBillingDate;

    if (nextBillingDate === existing.nextBillingDate) {
      await env.DB.prepare(
        "UPDATE subscriptions SET status = ?, updated_at = datetime('now') WHERE id = ? AND tenant_id = ?",
      )
        .bind(input.status, id, tenantId)
        .run();
    } else {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE subscriptions
           SET status = ?, next_billing_date = ?, renewal_blocked_reason = NULL,
               updated_at = datetime('now')
           WHERE id = ? AND tenant_id = ?`,
        ).bind(input.status, nextBillingDate, id, tenantId),
        // A linked charge only ever means the upcoming one, so older cycles are released.
        env.DB.prepare(
          `UPDATE transactions SET subscription_id = NULL, updated_at = datetime('now')
           WHERE tenant_id = ? AND subscription_id = ? AND date < ?`,
        ).bind(tenantId, id, nextBillingDate),
      ]);
    }

    const updated = await findSubscription(env, tenantId, id);
    if (!updated) throw new Error("Updated subscription could not be read back.");
    return updated;
  },

  async update(env, tenantId, id, input) {
    const existing = await findSubscription(env, tenantId, id);
    if (!existing) {
      throw new HttpError(404, "subscription_not_found", "Subscription not found.");
    }
    await validateCategory(env, tenantId, input.categoryId);
    await validateAccount(env, tenantId, input.accountId);
    const currency = input.currency ?? existing.currency;

    const statements = [
      env.DB.prepare(
        `UPDATE subscriptions SET name = ?, amount_minor = ?, currency = ?, billing_cycle = ?, next_billing_date = ?, account_id = ?, category_id = ?, updated_at = datetime('now') WHERE id = ? AND tenant_id = ?`,
      ).bind(
        input.name,
        input.amountMinor,
        currency,
        input.billingCycle,
        input.nextBillingDate,
        input.accountId,
        input.categoryId,
        id,
        tenantId,
      ),
    ];
    const linkedChargeId = await findLinkedChargeId(env, tenantId, id);
    if (linkedChargeId) {
      statements.push(updateLinkedChargeStatement(env, tenantId, id, { ...input, currency }));
    }
    await env.DB.batch(statements);

    const updated = await findSubscription(env, tenantId, id);
    if (!updated) throw new Error("Updated subscription could not be read back.");
    return updated;
  },

  async remove(env, tenantId, id) {
    const existing = await findSubscription(env, tenantId, id);
    if (!existing) {
      throw new HttpError(404, "subscription_not_found", "Subscription not found.");
    }
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE transactions SET subscription_id = NULL, updated_at = datetime('now') WHERE tenant_id = ? AND subscription_id = ?",
      ).bind(tenantId, id),
      env.DB.prepare("DELETE FROM subscriptions WHERE id = ? AND tenant_id = ?").bind(id, tenantId),
    ]);
  },

  async listDueRenewals(env, dueDate, limit, tenantId) {
    const rows = await env.DB.prepare(
      `SELECT s.id, s.tenant_id AS tenantId, s.account_id AS accountId, a.name AS accountName,
              s.category_id AS categoryId, s.name, s.billing_cycle AS billingCycle,
              s.amount_minor AS amountMinor, s.currency, s.next_billing_date AS nextBillingDate,
              a.archived AS accountArchived,
              COALESCE((
                SELECT SUM(t.amount_minor) FROM transactions t
                WHERE t.tenant_id = s.tenant_id AND t.account_id = s.account_id
                  AND t.currency = s.currency
                  AND (t.kind != 'transfer' OR t.transfer_group_id IS NOT NULL)
              ), 0) AS balanceMinor,
              (s.last_charged_date IS NOT NULL
                AND s.last_charged_date >= s.next_billing_date) AS charged
       FROM subscriptions s
       JOIN accounts a ON a.id = s.account_id AND a.tenant_id = s.tenant_id
       WHERE s.status = 'active' AND s.account_id IS NOT NULL
         AND date(s.next_billing_date) <= date(?)
         AND (? IS NULL OR s.tenant_id = ?)
       ORDER BY s.next_billing_date, s.id
       LIMIT ?`,
    )
      .bind(
        dueDate,
        tenantId ?? null,
        tenantId ?? null,
        Math.max(1, Math.min(200, Math.trunc(limit))),
      )
      .all<
        Omit<DueSubscriptionRenewal, "charged" | "accountArchived" | "currency"> & {
          currency: string;
          charged: number;
          accountArchived: number;
        }
      >();
    return rows.results.map((row) => ({
      ...row,
      currency: storedCurrency(row.currency),
      charged: Boolean(row.charged),
      accountArchived: Boolean(row.accountArchived),
    }));
  },

  async postRenewalCharge(env, renewal, nextBillingDate) {
    const results = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO transactions (
           id, tenant_id, account_id, category_id, date, description, amount_minor,
           currency, kind, source_kind, subscription_id
         )
         SELECT ?, s.tenant_id, s.account_id, s.category_id, s.next_billing_date, s.name,
                -ABS(s.amount_minor), s.currency, 'expense', 'manual', s.id
         FROM subscriptions s
         WHERE s.id = ? AND s.tenant_id = ? AND s.status = 'active'
           AND s.next_billing_date = ?`,
      ).bind(crypto.randomUUID(), renewal.id, renewal.tenantId, renewal.nextBillingDate),
      advanceScheduleStatement(env, renewal, nextBillingDate),
      releaseSettledChargesStatement(env, renewal),
    ]);
    return (results[1]?.meta.changes ?? 0) === 1;
  },

  async markRenewalBlocked(env, renewal, reason) {
    // Only on a change, so the five minute sweep does not rewrite and republish the row every pass.
    await env.DB.prepare(
      `UPDATE subscriptions SET renewal_blocked_reason = ?, updated_at = datetime('now')
       WHERE id = ? AND tenant_id = ? AND status = 'active'
         AND (renewal_blocked_reason IS NULL OR renewal_blocked_reason != ?)`,
    )
      .bind(reason, renewal.id, renewal.tenantId, reason)
      .run();
  },

  async advanceRenewalSchedule(env, renewal, nextBillingDate) {
    const results = await env.DB.batch([
      advanceScheduleStatement(env, renewal, nextBillingDate),
      releaseSettledChargesStatement(env, renewal),
    ]);
    return (results[0]?.meta.changes ?? 0) === 1;
  },

  async createRenewalNotification(env, notice) {
    const result = await env.DB.prepare(
      `INSERT INTO subscription_renewal_notifications
         (id, tenant_id, subscription_id, due_date, subscription_name, amount_minor,
          currency, account_name, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (subscription_id, due_date) DO NOTHING`,
    )
      .bind(
        notice.id,
        notice.tenantId,
        notice.subscriptionId,
        notice.dueDate,
        notice.subscriptionName,
        notice.amountMinor,
        notice.currency,
        notice.accountName,
        notice.reason,
      )
      .run();
    return (result.meta.changes ?? 0) === 1;
  },

  async claimRenewalNotification(env, id) {
    const result = await env.DB.prepare(
      `UPDATE subscription_renewal_notifications
       SET status = 'pending', attempts = attempts + 1, lease_until = ?,
           last_error_code = NULL, updated_at = datetime('now')
       WHERE id = ? AND status NOT IN ('sent', 'skipped') AND attempts < ?
         AND (lease_until IS NULL OR lease_until < ?)`,
    )
      .bind(notificationLease(), id, NOTIFICATION_ATTEMPT_LIMIT, new Date().toISOString())
      .run();
    if ((result.meta.changes ?? 0) === 0) return null;
    return findRenewalNotification(env, id);
  },

  async claimPendingRenewalNotifications(env, limit) {
    const rows = await env.DB.prepare(
      `SELECT id FROM subscription_renewal_notifications
       WHERE status NOT IN ('sent', 'skipped') AND attempts < ?
         AND (lease_until IS NULL OR lease_until < ?)
       ORDER BY created_at LIMIT ?`,
    )
      .bind(
        NOTIFICATION_ATTEMPT_LIMIT,
        new Date().toISOString(),
        Math.max(1, Math.min(100, Math.trunc(limit))),
      )
      .all<{ id: string }>();

    const claimed: SubscriptionRenewalNotification[] = [];
    for (const row of rows.results) {
      const notice = await this.claimRenewalNotification(env, row.id);
      if (notice) claimed.push(notice);
    }
    return claimed;
  },

  async finishRenewalNotification(env, id, status, errorCode) {
    await env.DB.prepare(
      `UPDATE subscription_renewal_notifications
       SET status = ?, lease_until = NULL, last_error_code = ?,
           sent_at = CASE WHEN ? = 'sent' THEN datetime('now') ELSE sent_at END,
           updated_at = datetime('now')
       WHERE id = ?`,
    )
      .bind(status, errorCode, status, id)
      .run();
  },
};
