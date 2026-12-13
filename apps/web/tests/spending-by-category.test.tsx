// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SpendingByCategory } from "../src/components/dashboard/SpendingByCategory";
import { categoryRangePeriod } from "../src/lib/dashboard";

afterEach(cleanup);

describe("SpendingByCategory", () => {
  it("offers a dedicated month picker and names the empty month state", () => {
    const onMonthChange = vi.fn();

    render(
      <MemoryRouter>
        <SpendingByCategory
          data={[]}
          range="month"
          onRangeChange={vi.fn()}
          month="2026-07"
          maxMonth="2026-08"
          onMonthChange={onMonthChange}
        />
      </MemoryRouter>,
    );

    const monthPicker = screen.getByRole("button", {
      name: "Spending breakdown month: July 2026",
    });
    expect(monthPicker).toHaveTextContent("July 2026");
    expect(screen.getByText("No expenses in this month")).toBeInTheDocument();

    fireEvent.click(monthPicker);
    expect(screen.getByRole("button", { name: "September 2026" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "June 2026" }));
    expect(onMonthChange).toHaveBeenCalledWith("2026-06");
  });

  it("provides a keyboard-focusable scroll region for long category lists", () => {
    render(
      <MemoryRouter>
        <SpendingByCategory
          data={Array.from({ length: 12 }, (_, index) => ({
            categoryId: `category-${index}`,
            name: `Category ${index + 1}`,
            color: "#123456",
            amountMinor: 12_000 - index * 500,
            sharePercent: 10 - index * 0.5,
          }))}
          range="month"
          onRangeChange={vi.fn()}
          month="2026-08"
          maxMonth="2026-08"
          onMonthChange={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("region", { name: "Category spending list" })).toHaveAttribute(
      "tabindex",
      "0",
    );
  });

  it("scopes the accessible breakdown table row headers", () => {
    render(
      <MemoryRouter>
        <SpendingByCategory
          data={[
            {
              categoryId: "food",
              name: "Food & dining",
              color: "#dc8b3f",
              amountMinor: 120_000,
              sharePercent: 60,
            },
            {
              categoryId: "transport",
              name: "Transport",
              color: "#2563eb",
              amountMinor: 80_000,
              sharePercent: 40,
            },
          ]}
          range="month"
          onRangeChange={vi.fn()}
          month="2026-08"
          maxMonth="2026-08"
          onMonthChange={vi.fn()}
        />
      </MemoryRouter>,
    );

    const table = screen.getByRole("table", { name: "Spending by category" });
    const rowHeaders = within(table).getAllByRole("rowheader");
    expect(rowHeaders).toHaveLength(2);
    for (const header of rowHeaders) {
      expect(header).toHaveAttribute("scope", "row");
    }
  });

  it("gives every category row the same icon tile, with the slice color when there is no emoji", () => {
    const { container } = render(
      <MemoryRouter>
        <SpendingByCategory
          data={[
            {
              categoryId: "gifts",
              name: "Gifts",
              color: "#d9779f",
              iconEmoji: "🎁",
              amountMinor: 44_700,
              sharePercent: 60,
            },
            {
              categoryId: "uncategorized",
              name: "Uncategorized",
              color: "#6b7280",
              amountMinor: 30_000,
              sharePercent: 40,
            },
          ]}
          range="month"
          onRangeChange={vi.fn()}
          month="2026-12"
          maxMonth="2026-12"
          onMonthChange={vi.fn()}
        />
      </MemoryRouter>,
    );

    const rows = container.querySelectorAll(".category-row");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.firstElementChild).toHaveClass("category-chip-emoji");
    }
    expect(rows[0]?.firstElementChild).toHaveTextContent("🎁");
    expect(rows[1]?.querySelector(".category-chip-emoji > .color-dot")).toHaveStyle({
      backgroundColor: "#6b7280",
    });
  });

  it("switches between Month, Year and All time and steps through years", () => {
    const onRangeChange = vi.fn();
    const onMonthChange = vi.fn();
    const props = {
      data: [],
      month: "2026-03",
      maxMonth: "2026-12",
      onRangeChange,
      onMonthChange,
    };
    const { rerender } = render(
      <MemoryRouter>
        <SpendingByCategory {...props} range="month" />
      </MemoryRouter>,
    );

    const periods = screen.getByRole("radiogroup", { name: "Spending breakdown period" });
    expect(within(periods).getByRole("radio", { name: "Month" })).toBeChecked();
    fireEvent.click(within(periods).getByRole("radio", { name: "Year" }));
    expect(onRangeChange).toHaveBeenCalledWith("year");

    rerender(
      <MemoryRouter>
        <SpendingByCategory {...props} range="year" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: /Spending breakdown month/ })).toBeNull();
    expect(screen.getByText("No expenses in 2026")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show 2027" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Show 2025" }));
    expect(onMonthChange).toHaveBeenCalledWith("2025-03");

    rerender(
      <MemoryRouter>
        <SpendingByCategory {...props} range="all" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("group", { name: "Spending breakdown year" })).toBeNull();
    expect(screen.getByText("No expenses yet")).toBeInTheDocument();
    fireEvent.keyDown(within(periods).getByRole("radio", { name: "All time" }), {
      key: "ArrowRight",
    });
    expect(onRangeChange).toHaveBeenLastCalledWith("month");
  });

  it("reads the whole month, the calendar year, or everything through the latest year", () => {
    expect(categoryRangePeriod("month", "2024-02", "2026-12")).toEqual({
      from: "2024-02-01",
      to: "2024-02-29",
    });
    expect(categoryRangePeriod("year", "2025-07", "2026-12")).toEqual({
      from: "2025-01-01",
      to: "2025-12-31",
    });
    expect(categoryRangePeriod("all", "2025-07", "2026-08")).toEqual({
      from: "0000-01-01",
      to: "2026-12-31",
    });
  });
});
