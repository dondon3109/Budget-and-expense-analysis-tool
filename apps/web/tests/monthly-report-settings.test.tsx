// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const getMonthlyReportSettings = vi.hoisted(() => vi.fn());
const updateMonthlyReportSettings = vi.hoisted(() => vi.fn());
const unsubscribeMonthlyReport = vi.hoisted(() => vi.fn());

vi.mock("../src/lib/api", async (importOriginal) => ({
  ...(await importOriginal()),
  getMonthlyReportSettings,
  updateMonthlyReportSettings,
  unsubscribeMonthlyReport,
}));

vi.mock("../src/components/navigation/PublicHeader", () => ({ PublicHeader: () => null }));
vi.mock("../src/components/legal/LegalFooter", () => ({ LegalFooter: () => null }));

import { MonthlyReportSettings } from "../src/components/account/MonthlyReportSettings";
import { MonthlyReportUnsubscribePage } from "../src/pages/MonthlyReportUnsubscribePage";

const workspace = { key: "user:user-1", userId: "user-1" } as const;
const TOKEN = "a".repeat(43);

function renderWithQueries(children: React.ReactNode, entry = "/") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MonthlyReportSettings", () => {
  it("turns the monthly report email on", async () => {
    getMonthlyReportSettings.mockResolvedValue({ enabled: false });
    updateMonthlyReportSettings.mockResolvedValue({ enabled: true });
    renderWithQueries(<MonthlyReportSettings workspace={workspace} />);

    const toggle = screen.getByRole("switch", { name: "Email me a monthly spending report" });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);

    await waitFor(() => expect(toggle).toBeChecked());
    expect(updateMonthlyReportSettings).toHaveBeenCalledWith(workspace, { enabled: true });
  });

  it("says so when the setting cannot be saved", async () => {
    getMonthlyReportSettings.mockResolvedValue({ enabled: true });
    updateMonthlyReportSettings.mockRejectedValue(new Error("offline"));
    renderWithQueries(<MonthlyReportSettings workspace={workspace} />);

    const toggle = screen.getByRole("switch", { name: "Email me a monthly spending report" });
    await waitFor(() => expect(toggle).toBeChecked());
    fireEvent.click(toggle);

    expect(await screen.findByRole("alert")).toHaveTextContent("could not be saved");
    expect(toggle).toBeChecked();
  });
});

describe("MonthlyReportUnsubscribePage", () => {
  it("turns the email off only after a press", async () => {
    unsubscribeMonthlyReport.mockResolvedValue(undefined);
    renderWithQueries(
      <MonthlyReportUnsubscribePage />,
      `/email/monthly-report/unsubscribe#${TOKEN}`,
    );

    expect(unsubscribeMonthlyReport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stop these emails" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Monthly report emails are off");
    expect(unsubscribeMonthlyReport.mock.calls[0]?.[0]).toBe(TOKEN);
  });

  it("explains an incomplete link instead of offering the button", () => {
    renderWithQueries(<MonthlyReportUnsubscribePage />, "/email/monthly-report/unsubscribe#abc");

    expect(screen.getByRole("heading", { name: "This link is not complete." })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Stop these emails" })).not.toBeInTheDocument();
  });
});
