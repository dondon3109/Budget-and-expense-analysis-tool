import type { CashflowTrend, DashboardSummary } from "@zoption/shared";

import { daysInMonth, monthStart } from "./calendar";

export type TrendState = "positive" | "negative" | "neutral";

export function isDashboardEmpty(
  data: DashboardSummary,
  cashflowTrend?: CashflowTrend,
  transactionCount?: number,
): boolean {
  const hasCashflowActivity = cashflowTrend?.points.some(
    (point) => point.incomeMinor !== 0 || point.expenseMinor !== 0,
  );
  return (
    (transactionCount === undefined || transactionCount === 0) &&
    !hasCashflowActivity &&
    data.metrics.moneyInMinor === 0 &&
    data.metrics.moneyOutMinor === 0 &&
    data.spendingByCategory.length === 0 &&
    data.budgetProgress.length === 0
  );
}

export function calculatePercentageChange(current: number, previous: number): number {
  if (previous === 0) return current === 0 ? 0 : current > 0 ? 100 : -100;
  return Math.round(((current - previous) / Math.abs(previous)) * 1_000) / 10;
}

export function trendState(percentage: number, increaseIsPositive = true): TrendState {
  if (percentage === 0) return "neutral";
  const increased = percentage > 0;
  return increased === increaseIsPositive ? "positive" : "negative";
}

export type CategoryRange = "month" | "year" | "all";

// The earliest date the shared ISO date schema accepts, so "All time" covers every saved
// transaction without a first-entry lookup.
const ALL_TIME_START = "0000-01-01";

function monthEnd(month: string): string {
  return `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
}

/**
 * The dashboard period the Spending by category card reads. All time ends with the latest
 * allowed year, like that year's Year view, so it never shows less than any single year.
 */
export function categoryRangePeriod(
  range: CategoryRange,
  month: string,
  maxMonth: string,
): { from: string; to: string } {
  if (range === "all") return { from: ALL_TIME_START, to: `${maxMonth.slice(0, 4)}-12-31` };
  if (range === "year") {
    const year = month.slice(0, 4);
    return { from: `${year}-01-01`, to: `${year}-12-31` };
  }
  return { from: monthStart(month), to: monthEnd(month) };
}
