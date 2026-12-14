import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import { getMonthlyReportSettings, updateMonthlyReportSettings } from "@/api/monthly-report";
import { MonthlyReportCard } from "./MonthlyReportCard";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("@react-native-community/netinfo", () => ({
  useNetInfo: () => ({ isInternetReachable: true, isConnected: true }),
}));
const mockGetAccessToken = async () => "token";
jest.mock("@/auth/session-state", () => ({
  useSessionSnapshot: () => ({
    status: "signed-in",
    subject: "user-1",
    getAccessToken: mockGetAccessToken,
  }),
}));
jest.mock("@/api/monthly-report", () => ({
  getMonthlyReportSettings: jest.fn(),
  updateMonthlyReportSettings: jest.fn(),
}));

describe("MonthlyReportCard", () => {
  beforeEach(() => jest.clearAllMocks());

  it("lets a paid plan turn the monthly email on", async () => {
    jest.mocked(getMonthlyReportSettings).mockResolvedValue({ enabled: false, paidPlan: true });
    jest.mocked(updateMonthlyReportSettings).mockResolvedValue({ enabled: true, paidPlan: true });
    await render(<MonthlyReportCard />);

    await fireEvent.press(await screen.findByRole("button", { name: "Monthly report, Off" }));
    await fireEvent(
      screen.getByLabelText("Email me a monthly spending report"),
      "valueChange",
      true,
    );

    expect(updateMonthlyReportSettings).toHaveBeenCalledWith(
      { accessToken: "token" },
      { enabled: true },
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Monthly report, On" })).toBeTruthy(),
    );
  });

  it("shows a Free plan the upgrade notice instead of the switch", async () => {
    jest.mocked(getMonthlyReportSettings).mockResolvedValue({ enabled: false, paidPlan: false });
    await render(<MonthlyReportCard />);

    await fireEvent.press(
      await screen.findByRole("button", { name: "Monthly report, Budget and Pro" }),
    );

    expect(screen.queryByLabelText("Email me a monthly spending report")).toBeNull();
    await fireEvent.press(screen.getByText("See plans"));
    expect(router.push).toHaveBeenCalledWith("/(app)/plan-billing");
  });
});
