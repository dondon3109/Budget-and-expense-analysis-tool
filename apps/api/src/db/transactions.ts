import {
  DEBT_OVERPAYMENT_MESSAGE,
  buildTransferLegs,
  isLiabilityAccountType,
  normalizeSignedAmount,
  OPENING_BALANCE_CATEGORY_SYSTEM_KEY,
  TRANSACTION_MAX_MINOR,
  transactionInputSchema,
  type BillingTier,
  type Currency,
  type TransactionCalendarMonth,
  type TransactionCalendarQuery,
  type TransactionExportQuery,
  type TransactionEntryMethod,
  type TransactionInput,
  type TransactionListItem,
  type TransactionListQuery,
  type TransactionPage,
  type TransactionUpdate,
} from "@zoption/shared";

export { buildTransferLegs } from "@zoption/shared";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { accounts, categories, debts } from "../../../../db/schema";
import {
  categoryRequiresPlanError,
  isCategoryPlanAvailable,
  readTier,
} from "../billing/entitlements";
import { HttpError } from "../errors";
import type { Bindings } from "../types";

export interface TransactionRepository {
  list(env: Bindings, tenantId: string, query: TransactionListQuery): Promise<TransactionPage>;
  calendar(
    env: Bindings,
    tenantId: string,
    query: TransactionCalendarQuery,
  ): Promise<TransactionCalendarMonth>;
  /**
   * `options.id` lets a caller key an income or expense row on something it already owns, so a
   * retried create finds the row instead of adding a second one. Transfers always mint ids.
   */
  create(
    env: Bindings,
    tenantId: string,
    input: TransactionInput,
    options?: { id?: string; authorUserId?: string },
  ): Promise<TransactionListItem>;
  /** `access.authorOnly` refuses a row someone else added: a family member's own-entries rule. */
  update(
    env: Bindings,
    tenantId: string,
    id: string,
    input: TransactionUpdate,
    access?: EntryAccess,
  ): Promise<TransactionListItem>;
  remove(env: Bindings, tenantId: string, id: string, access?: EntryAccess): Promise<void>;
  export(
    env: Bindings,
    tenantId: string,
    query: TransactionExportQuery,
  ): Promise<TransactionListItem[]>;
}

export type EntryAccess = { authorOnly?: string };

type TransactionRow = {
  id: string;
  date: string;
  description: string;
  amountMinor: number;
  currency: string;
  kind: "income" | "expense" | "transfer";
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  categoryIconEmoji: string | null;
  categorySystemKey: string | null;
  accountId: string | null;
  accountName: string | null;
  notes: string | null;
  debtId: string | null;
  debtName: string | null;
  createdAt: string;
  transferFeeMinor: number | null;
  transferGroupId: string | null;
  toAccountId: string | null;
  toAccountName: string | null;
  authorUserId: string | null;
  sharedCopy: number;
  sharedToFamiliesJson: string | null;
};

function nextMonthStart(month: string): string {
  const date = new Date(`${month}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 10);
}

/** json_group_array yields a JSON array of family tenant ids. */
function familyIds(value: string | null): string[] {
  if (!value) return [];
  const parsed: unknown = JSON.parse(value);
  return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
}

function normalizeRow(row: TransactionRow): TransactionListItem {
  const linkedTransfer = row.kind === "transfer" && row.transferGroupId !== null;
  const { sharedToFamiliesJson, ...rest } = row;
  return {
    ...rest,
    sharedCopy: Boolean(row.sharedCopy),
    sharedToFamilyIds: familyIds(sharedToFamiliesJson),
    amountMinor: linkedTransfer ? Math.abs(row.amountMinor) : row.amountMinor,
    currency: row.currency as Currency,
    accountName: row.accountName ?? "Unassigned",
    fromAccountId: linkedTransfer ? row.accountId : null,
    fromAccountName: linkedTransfer ? (row.accountName ?? "Unassigned") : null,
    toAccountId: linkedTransfer ? row.toAccountId : null,
    toAccountName: linkedTransfer ? (row.toAccountName ?? "Unassigned") : null,
    legacyTransfer: row.kind === "transfer" && !linkedTransfer,
  };
}

const LOGICAL_ROWS_SELECT = `SELECT
  t.id AS id,
  t.date AS date,
  t.description AS description,
  t.amount_minor AS amountMinor,
  t.transfer_fee_minor AS transferFeeMinor,
  t.currency AS currency,
  t.kind AS kind,
  c.id AS categoryId,
  c.name AS categoryName,
  c.color AS categoryColor,
  c.icon_emoji AS categoryIconEmoji,
  c.system_key AS categorySystemKey,
  t.account_id AS accountId,
  a.name AS accountName,
  t.notes AS notes,
  t.debt_id AS debtId,
  paid_debt.name AS debtName,
  t.created_at AS createdAt,
  t.transfer_group_id AS transferGroupId,
  peer.account_id AS toAccountId,
  destination.name AS toAccountName,
  t.created_by_user_id AS authorUserId,
  EXISTS (SELECT 1 FROM family_transaction_shares copy WHERE copy.family_transaction_id = t.id)
    AS sharedCopy,
  (SELECT json_group_array(link.family_tenant_id) FROM family_transaction_shares link
   WHERE link.source_transaction_id = t.id) AS sharedToFamiliesJson`;

const LOGICAL_ROWS_FROM = `FROM transactions t
  INNER JOIN categories c ON c.id = t.category_id AND c.tenant_id = t.tenant_id
  LEFT JOIN accounts a ON a.id = t.account_id AND a.tenant_id = t.tenant_id
  LEFT JOIN transactions peer
    ON peer.tenant_id = t.tenant_id
    AND peer.transfer_group_id = t.transfer_group_id
    AND peer.id != t.id
    AND peer.amount_minor > 0
  LEFT JOIN accounts destination ON destination.id = peer.account_id AND destination.tenant_id = t.tenant_id
  LEFT JOIN debts paid_debt ON paid_debt.id = t.debt_id AND paid_debt.tenant_id = t.tenant_id`;

type LogicalRowsSqlParts = {
  where: string;
  bindings: unknown[];
  orderBy: string;
};

function logicalRowsSqlParts(
  query: TransactionExportQuery,
  tenantId: string,
  transactionId?: string,
  options?: { toAsExclusive?: boolean },
): LogicalRowsSqlParts {
  const where = [
    "t.tenant_id = ?",
    "(t.kind != 'transfer' OR t.transfer_group_id IS NULL OR t.amount_minor < 0)",
  ];
  const bindings: unknown[] = [tenantId];

  if (transactionId) {
    where.push("t.id = ?");
    bindings.push(transactionId);
  }
  if (query.accountId) {
    where.push("(t.account_id = ? OR peer.account_id = ?)");
    bindings.push(query.accountId, query.accountId);
  }
  if (query.categoryId) {
    where.push("t.category_id = ?");
    bindings.push(query.categoryId);
  }
  if (query.kind) {
    where.push("t.kind = ?");
    bindings.push(query.kind);
  }
  if (query.from) {
    where.push("t.date >= ?");
    bindings.push(query.from);
  }
  if (query.to) {
    where.push(options?.toAsExclusive ? "t.date < ?" : "t.date <= ?");
    bindings.push(query.to);
  }
  if (query.search) {
    const pattern = `%${query.search.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
    where.push(`(
      t.description LIKE ? ESCAPE '\\'
      OR COALESCE(t.notes, '') LIKE ? ESCAPE '\\'
      OR COALESCE(a.name, '') LIKE ? ESCAPE '\\'
      OR COALESCE(destination.name, '') LIKE ? ESCAPE '\\'
      OR c.name LIKE ? ESCAPE '\\'
    )`);
    bindings.push(pattern, pattern, pattern, pattern, pattern);
  }

  const orderColumn =
    query.sortBy === "description"
      ? "t.description"
      : query.sortBy === "amount"
        ? "ABS(t.amount_minor)"
        : "t.date";
  const direction = query.sortDirection === "asc" ? "ASC" : "DESC";
  const orderBy =
    query.sortBy === "date"
      ? `${orderColumn} ${direction}, t.created_at DESC, t.id DESC`
      : `${orderColumn} ${direction}, t.date DESC, t.created_at DESC, t.id DESC`;

  return { where: where.join(" AND "), bindings, orderBy };
}

function logicalRowsSql(
  query: TransactionExportQuery,
  tenantId: string,
  limit: number,
): { sql: string; bindings: unknown[] } {
  const parts = logicalRowsSqlParts(query, tenantId);
  return {
    sql: `${LOGICAL_ROWS_SELECT}
      ${LOGICAL_ROWS_FROM}
      WHERE ${parts.where}
      ORDER BY ${parts.orderBy}
      LIMIT ?`,
    bindings: [...parts.bindings, limit],
  };
}

async function readLogicalRows(
  env: Bindings,
  tenantId: string,
  query: TransactionExportQuery,
  limit: number,
): Promise<TransactionListItem[]> {
  const statement = logicalRowsSql(query, tenantId, limit);
  const result = await env.DB.prepare(statement.sql)
    .bind(...statement.bindings)
    .all<TransactionRow>();
  return result.results.map(normalizeRow);
}

export async function validateTransactionReferences(
  env: Bindings,
  tenantId: string,
  input: TransactionInput,
  existingCategoryId?: string,
  readPlanTier: (env: Bindings, tenantId: string) => Promise<BillingTier> = readTier,
): Promise<void> {
  // The schemas cap REST input; this also covers writers that build their input (remittance
  // arrivals, family copies) and the push handlers, which map it to a per-operation rejection.
  if (Math.abs(input.amountMinor) > TRANSACTION_MAX_MINOR) {
    throw new HttpError(400, "amount_too_large", "The amount is too large.");
  }
  const db = drizzle(env.DB);
  const [category] = await db
    .select({
      kind: categories.kind,
      archived: categories.archived,
      systemKey: categories.systemKey,
      requiredPlan: categories.requiredPlan,
    })
    .from(categories)
    .where(and(eq(categories.id, input.categoryId), eq(categories.tenantId, tenantId)))
    .limit(1);
  // The opening balance sits in an archived category no picker offers; keeping it on an edit is fine.
  const keepsOpeningCategory =
    input.categoryId === existingCategoryId &&
    category?.systemKey === OPENING_BALANCE_CATEGORY_SYSTEM_KEY;
  if (!category || (category.archived && !keepsOpeningCategory)) {
    throw new HttpError(400, "invalid_category", "Choose an active category.");
  }
  if (category.kind !== input.kind) {
    throw new HttpError(
      400,
      "category_kind_mismatch",
      "The category type must match the transaction type.",
    );
  }
  if (
    input.categoryId !== existingCategoryId &&
    !isCategoryPlanAvailable(category.requiredPlan, await readPlanTier(env, tenantId))
  ) {
    throw categoryRequiresPlanError();
  }

  const accountIds =
    input.kind === "transfer" ? [input.fromAccountId, input.toAccountId] : [input.accountId];
  const found = await Promise.all(
    accountIds.map(async (accountId) => {
      const [account] = await db
        .select({ id: accounts.id, archived: accounts.archived, type: accounts.type })
        .from(accounts)
        .where(and(eq(accounts.id, accountId), eq(accounts.tenantId, tenantId)))
        .limit(1);
      return account;
    }),
  );
  if (found.some((account) => !account || account.archived)) {
    throw new HttpError(400, "invalid_account", "Choose an active account.");
  }

  const debtId = input.kind === "income" ? null : input.debtId;
  // A transfer pays a debt only by moving money into an account that holds what is owed.
  if (input.kind === "transfer" && debtId && !isLiabilityAccountType(found[1]!.type)) {
    throw new HttpError(
      400,
      "invalid_debt_payment_account",
      "Pay a debt into a credit card or payable account.",
    );
  }
  if (debtId) {
    const [debt] = await db
      .select({ id: debts.id })
      .from(debts)
      .where(and(eq(debts.id, debtId), eq(debts.tenantId, tenantId)))
      .limit(1);
    if (!debt) throw new HttpError(400, "invalid_debt", "Choose a debt from this workspace.");
  }
}

export async function findTransaction(
  env: Bindings,
  tenantId: string,
  id: string,
): Promise<TransactionListItem | null> {
  const parts = logicalRowsSqlParts({ sortBy: "date", sortDirection: "desc" }, tenantId, id);
  const row = await env.DB.prepare(
    `${LOGICAL_ROWS_SELECT}
     ${LOGICAL_ROWS_FROM}
     WHERE ${parts.where}
     LIMIT 1`,
  )
    .bind(...parts.bindings)
    .first<TransactionRow>();
  return row ? normalizeRow(row) : null;
}

export function insertStatement(
  env: Bindings,
  values: {
    id: string;
    tenantId: string;
    accountId: string;
    categoryId: string;
    date: string;
    description: string;
    amountMinor: number;
    currency: Currency;
    kind: TransactionInput["kind"];
    notes?: string;
    debtId?: string | null;
    transferGroupId?: string;
    transferFeeMinor?: number | null;
    entryMethod?: TransactionEntryMethod;
    authorUserId?: string;
  },
) {
  return env.DB.prepare(
    `INSERT INTO transactions (
      id, tenant_id, account_id, category_id, date, description, amount_minor, currency, kind, notes, debt_id, transfer_group_id, transfer_fee_minor, source_kind, entry_method, created_by_user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)`,
  ).bind(
    values.id,
    values.tenantId,
    values.accountId,
    values.categoryId,
    values.date,
    values.description,
    values.amountMinor,
    values.currency,
    values.kind,
    values.notes || null,
    values.debtId ?? null,
    values.transferGroupId ?? null,
    values.transferFeeMinor ?? null,
    values.entryMethod ?? null,
    values.authorUserId ?? null,
  );
}

/** Family members change only the entries they added; the route omits `access` for the owner. */
async function assertEntryAccess(
  env: Bindings,
  tenantId: string,
  id: string,
  access: EntryAccess | undefined,
): Promise<void> {
  if (!access?.authorOnly) return;
  const row = await env.DB.prepare(
    "SELECT created_by_user_id AS authorUserId FROM transactions WHERE id = ? AND tenant_id = ?",
  )
    .bind(id, tenantId)
    .first<{ authorUserId: string | null }>();
  if (row && row.authorUserId !== access.authorOnly) {
    throw new HttpError(
      403,
      "family_entry_not_yours",
      "Only the person who added this entry, or the family owner, can change it.",
    );
  }
}

export type DebtPayment = { debtId: string; amountMinor: number } | null;

/**
 * An extra SQL condition every balance write must meet. Mobile sync batches do not roll back
 * when a revision-guarded write misses, so their debt writes require the operation's
 * idempotency row, which the batch inserts only after the guarded write lands.
 */
export interface DebtPaymentGuard {
  condition: string;
  bindings: unknown[];
}

/**
 * Records a linked debt payment against the debt balance. The balance never drops below zero,
 * and reaching zero marks the debt paid. `debt_payment_applied` keeps what the payment really
 * took off, which is less than its amount when it overpays, so reversing it gives back exactly
 * that. `paymentKey` is the expense's id, or the transfer group's id for a transfer.
 */
function applyDebtPayment(
  env: Bindings,
  tenantId: string,
  paymentKey: string,
  payment: NonNullable<DebtPayment>,
  guard?: DebtPaymentGuard,
): D1PreparedStatement[] {
  const guarded = guard ? ` AND ${guard.condition}` : "";
  const guardBindings = guard?.bindings ?? [];
  return [
    env.DB.prepare(
      `INSERT OR REPLACE INTO debt_payment_applied (tenant_id, payment_key, debt_id, applied_minor)
       SELECT tenant_id, ?, id, MIN(?, MAX(0, balance_minor)) FROM debts
       WHERE id = ? AND tenant_id = ?${guarded}`,
    ).bind(paymentKey, payment.amountMinor, payment.debtId, tenantId, ...guardBindings),
    env.DB.prepare(
      `UPDATE debts
         SET balance_minor = MAX(0, balance_minor - ?),
             status = CASE WHEN balance_minor - ? <= 0 THEN 'paid' ELSE 'active' END,
             updated_at = datetime('now')
       WHERE id = ? AND tenant_id = ?${guarded}`,
    ).bind(payment.amountMinor, payment.amountMinor, payment.debtId, tenantId, ...guardBindings),
  ];
}

/**
 * Gives a reversed payment back to its debt, which marks the debt active again once it owes
 * anything. A payment recorded before `debt_payment_applied` existed has no row there and gives
 * back its full amount.
 */
function reverseDebtPayment(
  env: Bindings,
  tenantId: string,
  paymentKey: string,
  payment: NonNullable<DebtPayment>,
  guard?: DebtPaymentGuard,
): D1PreparedStatement[] {
  const guarded = guard ? ` AND ${guard.condition}` : "";
  const guardBindings = guard?.bindings ?? [];
  return [
    env.DB.prepare(
      `UPDATE debts
         SET balance_minor = balance_minor + restored.minor,
             status = CASE WHEN balance_minor + restored.minor <= 0 THEN 'paid' ELSE 'active' END,
             updated_at = datetime('now')
       FROM (SELECT COALESCE(
               (SELECT applied_minor FROM debt_payment_applied
                WHERE tenant_id = ?1 AND payment_key = ?2 AND debt_id = ?3),
               ?4) AS minor) AS restored
       WHERE id = ?3 AND tenant_id = ?1${guarded}`,
    ).bind(tenantId, paymentKey, payment.debtId, payment.amountMinor, ...guardBindings),
    env.DB.prepare(
      `DELETE FROM debt_payment_applied WHERE tenant_id = ? AND payment_key = ?${guarded}`,
    ).bind(tenantId, paymentKey, ...guardBindings),
  ];
}

/**
 * The balance writes for a payment that is recorded, dropped, re-linked, or re-priced: it gives
 * back what it took before applying the new one. An unchanged payment yields no writes.
 */
export function debtPaymentChanges(
  env: Bindings,
  tenantId: string,
  paymentKey: string,
  previous: DebtPayment,
  next: DebtPayment,
  guard?: DebtPaymentGuard,
): D1PreparedStatement[] {
  if (previous?.debtId === next?.debtId && previous?.amountMinor === next?.amountMinor) return [];
  return [
    ...(previous ? reverseDebtPayment(env, tenantId, paymentKey, previous, guard) : []),
    ...(next ? applyDebtPayment(env, tenantId, paymentKey, next, guard) : []),
  ];
}

/**
 * Refuses a payment that is more than the debt still owes. An edit may use what the same payment
 * already took off, which the write gives back first. A missing debt is left to
 * `validateTransactionReferences`, and an unchanged payment passes, so an old overpayment can
 * still have its other fields edited.
 */
export async function assertDebtPaymentFits(
  env: Bindings,
  tenantId: string,
  paymentKey: string,
  previous: DebtPayment,
  next: DebtPayment,
): Promise<void> {
  if (!next) return;
  if (previous?.debtId === next.debtId && previous.amountMinor === next.amountMinor) return;
  const debt = await env.DB.prepare(
    `SELECT balance_minor AS balanceMinor,
            (SELECT applied_minor FROM debt_payment_applied
             WHERE tenant_id = ?1 AND payment_key = ?2 AND debt_id = ?3) AS appliedMinor
     FROM debts WHERE id = ?3 AND tenant_id = ?1`,
  )
    .bind(tenantId, paymentKey, next.debtId)
    .first<{ balanceMinor: number; appliedMinor: number | null }>();
  if (!debt) return;
  const givenBack =
    previous?.debtId === next.debtId ? (debt.appliedMinor ?? previous.amountMinor) : 0;
  if (next.amountMinor > Math.max(0, debt.balanceMinor) + givenBack) {
    throw new HttpError(400, "debt_overpayment", DEBT_OVERPAYMENT_MESSAGE);
  }
}

/** The payment an income or expense row makes today: its debt link and absolute amount. */
export async function readTransactionDebtPayment(
  env: Bindings,
  tenantId: string,
  id: string,
): Promise<DebtPayment> {
  const row = await env.DB.prepare(
    `SELECT debt_id AS debtId, amount_minor AS amountMinor
     FROM transactions WHERE id = ? AND tenant_id = ? AND kind = 'expense'`,
  )
    .bind(id, tenantId)
    .first<{ debtId: string | null; amountMinor: number }>();
  return row?.debtId ? { debtId: row.debtId, amountMinor: Math.abs(row.amountMinor) } : null;
}

/**
 * A transfer's debt link lives on its sender leg, the row list reads return, and pays
 * off what reached the liability account: the receiver leg's amount, after any fee.
 */
export async function readTransferDebtPayment(
  env: Bindings,
  tenantId: string,
  transferGroupId: string,
): Promise<DebtPayment> {
  const row = await env.DB.prepare(
    `SELECT sender.debt_id AS debtId, receiver.amount_minor AS amountMinor
     FROM transactions sender
     INNER JOIN transactions receiver
       ON receiver.tenant_id = sender.tenant_id
       AND receiver.transfer_group_id = sender.transfer_group_id
       AND receiver.amount_minor > 0
     WHERE sender.tenant_id = ? AND sender.transfer_group_id = ? AND sender.amount_minor < 0
     LIMIT 1`,
  )
    .bind(tenantId, transferGroupId)
    .first<{ debtId: string | null; amountMinor: number }>();
  return row?.debtId ? { debtId: row.debtId, amountMinor: row.amountMinor } : null;
}

const EXPORT_ROW_LIMIT = 5000;

export const transactionRepository: TransactionRepository = {
  async list(env, tenantId, query) {
    const parts = logicalRowsSqlParts(query, tenantId);
    const offset = (query.page - 1) * query.pageSize;
    const countQuery = `SELECT COUNT(*) AS total
      ${LOGICAL_ROWS_FROM}
      WHERE ${parts.where}`;
    const pageQuery = `${LOGICAL_ROWS_SELECT}
      ${LOGICAL_ROWS_FROM}
      WHERE ${parts.where}
      ORDER BY ${parts.orderBy}
      LIMIT ? OFFSET ?`;
    const [countRow, pageResult] = await Promise.all([
      env.DB.prepare(countQuery)
        .bind(...parts.bindings)
        .first<{ total: number | string }>(),
      env.DB.prepare(pageQuery)
        .bind(...parts.bindings, query.pageSize, offset)
        .all<TransactionRow>(),
    ]);
    const total = Number(countRow?.total ?? 0);
    return {
      items: pageResult.results.map(normalizeRow),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  },

  async calendar(env, tenantId, query) {
    const monthEnd = nextMonthStart(query.month);
    const parts = logicalRowsSqlParts(
      { sortBy: "date", sortDirection: "asc", from: query.month, to: monthEnd },
      tenantId,
      undefined,
      // The upper bound is the first day of the next month, so it must be excluded.
      { toAsExclusive: true },
    );
    const [monthResult, existsResult] = await env.DB.batch([
      env.DB.prepare(
        `${LOGICAL_ROWS_SELECT}
         ${LOGICAL_ROWS_FROM}
         WHERE ${parts.where}
         ORDER BY ${parts.orderBy}`,
      ).bind(...parts.bindings),
      env.DB.prepare("SELECT 1 AS found FROM transactions WHERE tenant_id = ? LIMIT 1").bind(
        tenantId,
      ),
    ]);
    if (!monthResult || !existsResult) throw new Error("Calendar batch failed.");
    const items = (monthResult.results as TransactionRow[]).map(normalizeRow);
    if (items.length > 5000) {
      throw new HttpError(
        413,
        "calendar_month_too_large",
        "This month has too many records for the calendar. Use Transactions to review it.",
      );
    }
    return {
      month: query.month,
      currency: "PHP",
      hasAnyTransactions: existsResult.results.length > 0,
      items,
    };
  },

  async create(env, tenantId, input, options = {}) {
    await validateTransactionReferences(env, tenantId, input);
    if (input.kind === "transfer") {
      const groupId = crypto.randomUUID();
      const fromId = crypto.randomUUID();
      const toId = crypto.randomUUID();
      const [fromLeg, toLeg] = buildTransferLegs(input);
      const debtId = input.debtId ?? null;
      const payment = debtId ? { debtId, amountMinor: toLeg.amountMinor } : null;
      await assertDebtPaymentFits(env, tenantId, groupId, null, payment);
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO transfer_groups (id, tenant_id, from_transaction_id, to_transaction_id)
           VALUES (?, ?, ?, ?)`,
        ).bind(groupId, tenantId, fromId, toId),
        insertStatement(env, {
          id: fromId,
          tenantId,
          accountId: fromLeg.accountId,
          categoryId: input.categoryId,
          date: input.date,
          description: fromLeg.description,
          amountMinor: fromLeg.amountMinor,
          currency: input.currency,
          kind: input.kind,
          notes: input.notes,
          debtId,
          transferGroupId: groupId,
          transferFeeMinor: fromLeg.transferFeeMinor,
          entryMethod: input.entryMethod,
          authorUserId: options.authorUserId,
        }),
        insertStatement(env, {
          id: toId,
          tenantId,
          accountId: toLeg.accountId,
          categoryId: input.categoryId,
          date: input.date,
          description: toLeg.description,
          amountMinor: toLeg.amountMinor,
          currency: input.currency,
          kind: input.kind,
          notes: input.notes,
          transferGroupId: groupId,
          transferFeeMinor: toLeg.transferFeeMinor,
          entryMethod: input.entryMethod,
          authorUserId: options.authorUserId,
        }),
        ...debtPaymentChanges(env, tenantId, groupId, null, payment),
      ]);
      const created = await findTransaction(env, tenantId, fromId);
      if (!created) throw new Error("Created transfer could not be read back.");
      return created;
    }

    const id = options.id ?? crypto.randomUUID();
    const insert = insertStatement(env, {
      id,
      tenantId,
      accountId: input.accountId,
      categoryId: input.categoryId,
      date: input.date,
      description: input.description,
      amountMinor: normalizeSignedAmount(input.amountMinor, input.kind),
      currency: input.currency,
      kind: input.kind,
      notes: input.notes,
      debtId: input.kind === "expense" ? input.debtId : null,
      entryMethod: input.entryMethod,
      authorUserId: options.authorUserId,
    });
    // The expense row and the linked debt's new balance are one atomic write.
    if (input.kind === "expense" && input.debtId) {
      const payment = { debtId: input.debtId, amountMinor: input.amountMinor };
      await assertDebtPaymentFits(env, tenantId, id, null, payment);
      await env.DB.batch([insert, ...debtPaymentChanges(env, tenantId, id, null, payment)]);
    } else {
      await insert.run();
    }
    const created = await findTransaction(env, tenantId, id);
    if (!created) throw new Error("Created transaction could not be read back.");
    return created;
  },

  async update(env, tenantId, id, input, access) {
    await assertEntryAccess(env, tenantId, id, access);
    const existing = await env.DB.prepare(
      `SELECT t.transfer_group_id AS transferGroupId, t.category_id AS categoryId,
              (
                SELECT sender.id
                FROM transactions sender
                WHERE sender.tenant_id = t.tenant_id
                  AND sender.transfer_group_id = t.transfer_group_id
                  AND sender.amount_minor < 0
                ORDER BY sender.id
                LIMIT 1
              ) AS canonicalTransferId
       FROM transactions t
       WHERE t.id = ? AND t.tenant_id = ?
       LIMIT 1`,
    )
      .bind(id, tenantId)
      .first<{
        transferGroupId: string | null;
        categoryId: string;
        canonicalTransferId: string | null;
      }>();
    if (!existing) throw new HttpError(404, "transaction_not_found", "Transaction not found.");
    if (existing.transferGroupId) {
      const parsed = transactionInputSchema.safeParse(input);
      if (!parsed.success || parsed.data.kind !== "transfer") {
        throw new HttpError(400, "invalid_transfer_update", "Provide complete transfer details.");
      }
      const previousPayment = await readTransferDebtPayment(
        env,
        tenantId,
        existing.transferGroupId,
      );
      // Omitting debtId keeps the stored link, as it does for an expense; null drops it.
      const nextDebtId =
        parsed.data.debtId === undefined ? (previousPayment?.debtId ?? null) : parsed.data.debtId;
      const transfer = { ...parsed.data, debtId: nextDebtId };
      await validateTransactionReferences(env, tenantId, transfer, existing.categoryId);
      const [fromLeg, toLeg] = buildTransferLegs(transfer);
      const nextPayment = nextDebtId
        ? { debtId: nextDebtId, amountMinor: toLeg.amountMinor }
        : null;
      await assertDebtPaymentFits(
        env,
        tenantId,
        existing.transferGroupId,
        previousPayment,
        nextPayment,
      );
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE transactions SET account_id = ?, category_id = ?, date = ?, description = ?, amount_minor = ?, currency = ?, kind = 'transfer', notes = ?, transfer_fee_minor = ?, debt_id = ?, updated_at = datetime('now') WHERE tenant_id = ? AND transfer_group_id = ? AND amount_minor < 0`,
        ).bind(
          fromLeg.accountId,
          transfer.categoryId,
          transfer.date,
          fromLeg.description,
          fromLeg.amountMinor,
          transfer.currency,
          transfer.notes || null,
          fromLeg.transferFeeMinor,
          nextDebtId,
          tenantId,
          existing.transferGroupId,
        ),
        env.DB.prepare(
          `UPDATE transactions SET account_id = ?, category_id = ?, date = ?, description = ?, amount_minor = ?, currency = ?, kind = 'transfer', notes = ?, transfer_fee_minor = ?, updated_at = datetime('now') WHERE tenant_id = ? AND transfer_group_id = ? AND amount_minor > 0`,
        ).bind(
          toLeg.accountId,
          transfer.categoryId,
          transfer.date,
          toLeg.description,
          toLeg.amountMinor,
          transfer.currency,
          transfer.notes || null,
          toLeg.transferFeeMinor,
          tenantId,
          existing.transferGroupId,
        ),
        ...debtPaymentChanges(
          env,
          tenantId,
          existing.transferGroupId,
          previousPayment,
          nextPayment,
        ),
      ]);
      const updated = await findTransaction(env, tenantId, existing.canonicalTransferId ?? id);
      if (!updated) throw new Error("Updated transfer could not be read back.");
      return updated;
    }

    const current = await findTransaction(env, tenantId, id);
    if (!current || current.kind === "transfer") {
      throw new HttpError(
        400,
        "legacy_transfer_read_only",
        "Replace this historical transfer with a new transfer between two accounts.",
      );
    }
    const nextKind = input.kind ?? current.kind;
    // Only an expense carries a debt link, so switching the kind to income drops it.
    const nextDebtId =
      nextKind === "expense"
        ? input.debtId === null
          ? null
          : (input.debtId ?? current.debtId ?? null)
        : null;
    const parsed = transactionInputSchema.safeParse({
      date: input.date ?? current.date,
      description: input.description ?? current.description,
      amountMinor: input.amountMinor ?? Math.abs(current.amountMinor),
      currency: input.currency ?? current.currency,
      kind: nextKind,
      categoryId: input.categoryId ?? current.categoryId,
      accountId: input.accountId ?? current.accountId,
      notes: input.notes !== undefined ? input.notes : (current.notes ?? undefined),
      ...(nextDebtId ? { debtId: nextDebtId } : {}),
    });
    if (!parsed.success || parsed.data.kind === "transfer") {
      throw new HttpError(400, "invalid_transaction_update", "Provide valid transaction details.");
    }
    const transaction = parsed.data;
    await validateTransactionReferences(env, tenantId, transaction, current.categoryId);
    const update = env.DB.prepare(
      `UPDATE transactions SET account_id = ?, category_id = ?, date = ?, description = ?, amount_minor = ?, currency = ?, kind = ?, notes = ?, debt_id = ?, updated_at = datetime('now') WHERE id = ? AND tenant_id = ?`,
    ).bind(
      transaction.accountId,
      transaction.categoryId,
      transaction.date,
      transaction.description,
      normalizeSignedAmount(transaction.amountMinor, transaction.kind),
      transaction.currency,
      transaction.kind,
      transaction.notes || null,
      nextDebtId,
      id,
      tenantId,
    );
    const previousPayment =
      current.kind === "expense" && current.debtId
        ? { debtId: current.debtId, amountMinor: Math.abs(current.amountMinor) }
        : null;
    const nextPayment =
      nextDebtId !== null ? { debtId: nextDebtId, amountMinor: transaction.amountMinor } : null;
    await assertDebtPaymentFits(env, tenantId, id, previousPayment, nextPayment);
    const paymentWrites = debtPaymentChanges(env, tenantId, id, previousPayment, nextPayment);
    if (paymentWrites.length > 0) {
      await env.DB.batch([update, ...paymentWrites]);
    } else {
      await update.run();
    }
    const updated = await findTransaction(env, tenantId, id);
    if (!updated) throw new Error("Updated transaction could not be read back.");
    return updated;
  },

  async remove(env, tenantId, id, access) {
    await assertEntryAccess(env, tenantId, id, access);
    const existing = await env.DB.prepare(
      `SELECT transfer_group_id AS transferGroupId, kind, amount_minor AS amountMinor, debt_id AS debtId
       FROM transactions WHERE id = ? AND tenant_id = ?`,
    )
      .bind(id, tenantId)
      .first<{
        transferGroupId: string | null;
        kind: "income" | "expense" | "transfer";
        amountMinor: number;
        debtId: string | null;
      }>();
    if (!existing) throw new HttpError(404, "transaction_not_found", "Transaction not found.");
    if (existing.transferGroupId) {
      const payment = await readTransferDebtPayment(env, tenantId, existing.transferGroupId);
      await env.DB.batch([
        env.DB.prepare(
          "DELETE FROM transactions WHERE tenant_id = ? AND transfer_group_id = ?",
        ).bind(tenantId, existing.transferGroupId),
        env.DB.prepare("DELETE FROM transfer_groups WHERE tenant_id = ? AND id = ?").bind(
          tenantId,
          existing.transferGroupId,
        ),
        ...debtPaymentChanges(env, tenantId, existing.transferGroupId, payment, null),
      ]);
      return;
    }
    const remove = env.DB.prepare("DELETE FROM transactions WHERE tenant_id = ? AND id = ?").bind(
      tenantId,
      id,
    );
    // Deleting a debt payment gives the money back to the debt in the same write.
    if (existing.kind === "expense" && existing.debtId) {
      await env.DB.batch([
        remove,
        ...debtPaymentChanges(
          env,
          tenantId,
          id,
          { debtId: existing.debtId, amountMinor: Math.abs(existing.amountMinor) },
          null,
        ),
      ]);
      return;
    }
    await remove.run();
  },

  async export(env, tenantId, query) {
    // One row past the cap: an over-limit export is refused without materialising
    // the tenant's whole transaction history first.
    const rows = await readLogicalRows(env, tenantId, query, EXPORT_ROW_LIMIT + 1);
    if (rows.length > EXPORT_ROW_LIMIT) {
      throw new HttpError(
        413,
        "export_too_large",
        "Narrow the filters to export 5,000 rows or fewer.",
      );
    }
    return rows;
  },
};
