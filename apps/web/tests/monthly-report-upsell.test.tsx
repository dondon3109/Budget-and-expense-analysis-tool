// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const getMonthlyReportSettings = vi.hoisted(() => vi.fn());

vi.mock("../src/lib/api", async (importOriginal) => ({
  ...(await importOriginal()),
  getMonthlyReportSettings,
}));

import { MonthlyReportUpsell } from "../src/components/dashboard/MonthlyReportUpsell";

const workspace = { key: "user:user-1", userId: "user-1" } as const;

function renderUpsell() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <MonthlyReportUpsell workspace={workspace} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("MonthlyReportUpsell", () => {
  it("tells a Free workspace about the monthly report until closed", async () => {
    getMonthlyReportSettings.mockResolvedValue({ enabled: false, paidPlan: false });
    renderUpsell();

    expect(await screen.findByRole("link", { name: "See plans" })).toHaveAttribute(
      "href",
      "/app/settings#plan-and-billing",
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss monthly report notice" }));
    expect(screen.queryByRole("link", { name: "See plans" })).not.toBeInTheDocument();

    cleanup();
    renderUpsell();
    expect(screen.queryByRole("link", { name: "See plans" })).not.toBeInTheDocument();
    expect(getMonthlyReportSettings).toHaveBeenCalledTimes(1);
  });

  it("stays hidden on a paid plan", async () => {
    getMonthlyReportSettings.mockResolvedValue({ enabled: true, paidPlan: true });
    renderUpsell();

    await waitFor(() => expect(getMonthlyReportSettings).toHaveBeenCalled());
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });
});
