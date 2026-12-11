import {
  currencyMetadata,
  isCurrency,
  OPENING_BALANCE_CATEGORY_SYSTEM_KEY,
  type Currency,
} from "@zoption/shared";

import { loadWorkspaceCurrency } from "../db/workspace-settings";
import { convertMinor, loadUnitsPerUsd, type UnitsPerUsd } from "../fx/rates";
import type { Bindings } from "../types";
import type { ReportPeriod } from "./period";

/** Categories listed in the email and given to the model; the rest are summed as "Other". */
export const TOP_CATEGORY_COUNT = 5;
/** Category names are user text; long ones are cut before they reach the email or the model. */
const CATEGORY_NAME_MAX = 40;

export interface CategorySpend {
  name: string;
  expenseMinor: number;
  previousExpenseMinor: number;
}

/**
 * Everything one report says, in integer minor units of the workspace currency. Built only from
 * totals: no transaction descriptions or notes, so none of that text reaches the email or the AI.
 */
export interface MonthlyReportSummary {
  period: ReportPeriod;
  currency: Currency;
  incomeMinor: number;
  expenseMinor: number;
  previousIncomeMinor: number;
  previousExpenseMinor: number;
  /** Income and expense entries in the reported month; transfers are not counted. */
  entryCount: number;
  /** Expense categories by spending, largest first, at most `TOP_CATEGORY_COUNT`. */
  topCategories: CategorySpend[];
  /** Spending in every expense category not in `topCategories`. */
  otherExpenseMinor: number;
}

export interface CategoryTotalRow {
  categoryId: string;
  categoryName: string;
  currency: string;
  kind: "income" | "expense";
  inReportedMonth: number;
  entries: number;
  totalMinor: number;
}

export function cleanCategoryName(name: string): string {
  // Strip control and bidi-override characters, then collapse whitespace.
  const flat = name
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!flat) return "Uncategorized";
  return flat.length <= CATEGORY_NAME_MAX ? flat : `${flat.slice(0, CATEGORY_NAME_MAX - 1)}…`;
}

function assertSafe(value: number): number {
  // A total past 2^53 cannot be exact; refuse it rather than send wrong figures.
  if (!Number.isSafeInteger(value)) throw new Error("monthly_report_total_out_of_range");
  return value;
}

/** Pure: folds per-category, per-currency SQL totals into the report. */
export function buildMonthlyReportSummary(
  period: ReportPeriod,
  currency: Currency,
  rows: readonly CategoryTotalRow[],
  rates: UnitsPerUsd,
): MonthlyReportSummary {
  let incomeMinor = 0;
  let expenseMinor = 0;
  let previousIncomeMinor = 0;
  let previousExpenseMinor = 0;
  let entryCount = 0;
  const categories = new Map<string, CategorySpend>();

  for (const row of rows) {
    if (!isCurrency(row.currency)) continue;
    const amount = assertSafe(
      convertMinor(assertSafe(Number(row.totalMinor)), row.currency, currency, rates),
    );
    const current = Number(row.inReportedMonth) === 1;
    if (current) entryCount += Number(row.entries);
    if (row.kind === "income") {
      if (current) incomeMinor += amount;
      else previousIncomeMinor += amount;
      continue;
    }
    if (current) expenseMinor += amount;
    else previousExpenseMinor += amount;
    const category = categories.get(row.categoryId) ?? {
      name: cleanCategoryName(row.categoryName),
      expenseMinor: 0,
      previousExpenseMinor: 0,
    };
    if (current) category.expenseMinor += amount;
    else category.previousExpenseMinor += amount;
    categories.set(row.categoryId, category);
  }

  const ranked = [...categories.values()]
    .filter((category) => category.expenseMinor > 0)
    .sort((a, b) => b.expenseMinor - a.expenseMinor || a.name.localeCompare(b.name));
  const topCategories = ranked.slice(0, TOP_CATEGORY_COUNT);
  const otherExpenseMinor = ranked
    .slice(TOP_CATEGORY_COUNT)
    .reduce((sum, category) => sum + category.expenseMinor, 0);

  return {
    period,
    currency,
    incomeMinor: assertSafe(incomeMinor),
    expenseMinor: assertSafe(expenseMinor),
    previousIncomeMinor: assertSafe(previousIncomeMinor),
    previousExpenseMinor: assertSafe(previousExpenseMinor),
    entryCount,
    topCategories,
    otherExpenseMinor: assertSafe(otherExpenseMinor),
  };
}

/**
 * Income and expense totals per category and currency for the reported month and the month
 * before. Transfers and opening balances are left out, as on the dashboard. A SQLite integer
 * overflow in SUM throws here; the caller catches it per workspace.
 */
export async function loadMonthlyReportSummary(
  env: Bindings,
  tenantId: string,
  period: ReportPeriod,
): Promise<MonthlyReportSummary> {
  const [rates, currency] = await Promise.all([
    loadUnitsPerUsd(env),
    loadWorkspaceCurrency(env, tenantId),
  ]);
  const { results } = await env.DB.prepare(
    `SELECT t.category_id AS categoryId,
            c.name AS categoryName,
            t.currency AS currency,
            t.kind AS kind,
            CASE WHEN t.date >= ?2 THEN 1 ELSE 0 END AS inReportedMonth,
            COUNT(*) AS entries,
            SUM(ABS(t.amount_minor)) AS totalMinor
     FROM transactions t
     JOIN categories c ON c.id = t.category_id AND c.tenant_id = t.tenant_id
     WHERE t.tenant_id = ?1
       AND t.kind IN ('income', 'expense')
       AND t.deleted_at IS NULL
       AND t.date >= ?3 AND t.date <= ?4
       AND (c.system_key IS NULL OR c.system_key != '${OPENING_BALANCE_CATEGORY_SYSTEM_KEY}')
     GROUP BY t.category_id, t.currency, t.kind, inReportedMonth`,
  )
    .bind(tenantId, period.from, period.previousFrom, period.to)
    .all<CategoryTotalRow>();
  return buildMonthlyReportSummary(period, currency, results, rates);
}

const formatters = new Map<Currency, Intl.NumberFormat>();

/** Display only, matching the web app: whole units with the currency symbol. */
export function formatReportMoney(amountMinor: number, currency: Currency): string {
  let formatter = formatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat(currencyMetadata[currency].locale, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    });
    formatters.set(currency, formatter);
  }
  return formatter.format(amountMinor / 100);
}

/** Whole-percent change from `previous` to `current`; null when there is nothing to compare. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) * 100) / previous);
}

/** Whole-percent share of `part` in `total`. */
export function sharePercent(part: number, total: number): number {
  return total > 0 ? Math.round((part * 100) / total) : 0;
}
