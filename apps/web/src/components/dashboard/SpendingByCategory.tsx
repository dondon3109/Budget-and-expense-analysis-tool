import type { DashboardSummary } from "@zoption/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, type CSSProperties, type KeyboardEvent } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Link } from "react-router-dom";

import { useReducedMotion } from "../../hooks/useReducedMotion";
import { shiftMonth } from "../../lib/calendar";
import type { CategoryRange } from "../../lib/dashboard";
import { formatMoney } from "../../lib/formatters";
import { MonthSelector } from "../month/MonthSelector";
import "./SpendingByCategory.css";

const rangeOptions: ReadonlyArray<{ value: CategoryRange; label: string }> = [
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
  { value: "all", label: "All time" },
];

interface Props {
  data: DashboardSummary["spendingByCategory"];
  range: CategoryRange;
  /** The chosen month; in the Year range only its year counts. */
  month: string;
  maxMonth: string;
  isLoading?: boolean;
  error?: Error | null;
  onRangeChange: (range: CategoryRange) => void;
  onMonthChange: (month: string) => void;
  onRetry?: () => void;
}

export function SpendingByCategory({
  data,
  range,
  month,
  maxMonth,
  isLoading = false,
  error,
  onRangeChange,
  onMonthChange,
  onRetry,
}: Props) {
  const reduceMotion = useReducedMotion();
  const optionRefs = useRef<Partial<Record<CategoryRange, HTMLButtonElement | null>>>({});
  const year = Number(month.slice(0, 4));
  const maxYear = Number(maxMonth.slice(0, 4));
  const emptyMessage =
    range === "all"
      ? "No expenses yet"
      : range === "year"
        ? `No expenses in ${year}`
        : "No expenses in this month";

  // Moving a year keeps the month, so switching back to Month lands near where they were.
  function showYear(nextYear: number) {
    const nextMonth = shiftMonth(month, (nextYear - year) * 12);
    onMonthChange(nextMonth > maxMonth ? maxMonth : nextMonth);
  }

  function handleRangeKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | undefined;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % rangeOptions.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + rangeOptions.length) % rangeOptions.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = rangeOptions.length - 1;
    }

    const next = nextIndex === undefined ? undefined : rangeOptions[nextIndex];
    if (!next) return;
    event.preventDefault();
    onRangeChange(next.value);
    optionRefs.current[next.value]?.focus();
  }

  return (
    <section className="panel category-panel" aria-labelledby="spending-title">
      <div className="panel-heading category-panel-heading">
        <div>
          <h2 id="spending-title">Spending by category</h2>
        </div>
        <div className="category-panel-actions">
          <div
            className="trend-view-options"
            role="radiogroup"
            aria-label="Spending breakdown period"
          >
            {rangeOptions.map((option, index) => {
              const selected = option.value === range;
              return (
                <button
                  key={option.value}
                  ref={(element) => {
                    optionRefs.current[option.value] = element;
                  }}
                  className="trend-view-option"
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  data-selected={selected || undefined}
                  onClick={() => onRangeChange(option.value)}
                  onKeyDown={(event) => handleRangeKeyDown(event, index)}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          {range === "month" && (
            <MonthSelector
              className="category-month-picker"
              label="Spending breakdown month"
              value={month}
              max={maxMonth}
              onChange={onMonthChange}
            />
          )}
          {range === "year" && (
            <div className="category-year-picker" role="group" aria-label="Spending breakdown year">
              <button
                type="button"
                aria-label={`Show ${year - 1}`}
                onClick={() => showYear(year - 1)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <strong aria-live="polite">{year}</strong>
              <button
                type="button"
                aria-label={`Show ${year + 1}`}
                disabled={year >= maxYear}
                onClick={() => showYear(year + 1)}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          <Link to="/app/transactions" className="text-button">
            View details
          </Link>
        </div>
      </div>
      {isLoading ? (
        <div className="panel-empty">
          <strong>Loading category spending…</strong>
        </div>
      ) : error ? (
        <div className="panel-empty" role="alert">
          <strong>Category spending could not be loaded.</strong>
          <p>{error.message}</p>
          {onRetry && (
            <button type="button" className="text-button" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      ) : data.length === 0 ? (
        <div className="panel-empty">
          <strong>{emptyMessage}</strong>
          <p>Add or import expense transactions to see how spending is distributed.</p>
        </div>
      ) : (
        <>
          <div className="donut-layout">
            {/* Not aria-hidden: recharts hardcodes tabindex="-1" on every pie sector
                (Pie.js:308/319) with no prop to remove it, so hiding this container left
                focusable nodes inside a hidden subtree. The accessible equivalent of this
                chart is the category list beside it; here the chart simply stays out of the
                tab order instead of pretending to be hidden. */}
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                {/* Decorative: the category list beside it carries the same data. */}
                <PieChart accessibilityLayer={false}>
                  <Pie
                    data={data}
                    dataKey="amountMinor"
                    innerRadius={64}
                    outerRadius={90}
                    paddingAngle={2}
                    cornerRadius={5}
                    stroke="var(--chart-slice-separator)"
                    strokeWidth={2}
                    activeShape={{ outerRadius: 94 }}
                    isAnimationActive={!reduceMotion}
                    animationDuration={460}
                    animationEasing="ease-out"
                  >
                    {data.map((entry) => (
                      <Cell key={entry.categoryId} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value) => formatMoney(Number(value))}
                    contentStyle={{
                      padding: "10px 12px",
                      background: "var(--chart-tooltip-bg)",
                      border: "1px solid var(--chart-tooltip-border)",
                      borderRadius: "var(--radius-md)",
                      boxShadow: "var(--shadow-raised)",
                      color: "var(--ink)",
                      fontFamily: "var(--font-mono)",
                      fontSize: 11,
                    }}
                    labelStyle={{
                      marginBottom: 5,
                      color: "var(--ink)",
                      fontFamily: "var(--font-ui)",
                      fontWeight: 700,
                    }}
                    itemStyle={{ color: "var(--ink)", padding: 0 }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-center">
                <span>Top category</span>
                <strong>{data[0]?.name}</strong>
              </div>
            </div>
            <div
              className="category-list"
              role="region"
              aria-label="Category spending list"
              // Always focusable. This is a capped scroll container (max-height 280px), and
              // gating the tab stop on a row count was a guess at the row height, so a list
              // that did overflow could still be unreachable by keyboard.
              tabIndex={0}
            >
              {data.map((item) => (
                <div className="category-row" key={item.categoryId}>
                  {/* Every row gets the same tinted tile so names line up; a category
                      without an emoji (Uncategorized) shows its slice color inside it. */}
                  <span
                    className="category-chip-emoji"
                    aria-hidden="true"
                    style={{ "--category-color": item.color } as CSSProperties}
                  >
                    {item.iconEmoji || (
                      <i className="color-dot" style={{ backgroundColor: item.color }} />
                    )}
                  </span>
                  <div>
                    <strong>{item.name}</strong>
                    <span>{item.sharePercent}% of spending</span>
                  </div>
                  <b>{formatMoney(item.amountMinor)}</b>
                </div>
              ))}
            </div>
          </div>
          <table className="sr-only">
            <caption>Spending by category</caption>
            <tbody>
              {data.map((item) => (
                <tr key={item.categoryId}>
                  <th scope="row">{item.name}</th>
                  <td>{formatMoney(item.amountMinor)}</td>
                  <td>{item.sharePercent}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
