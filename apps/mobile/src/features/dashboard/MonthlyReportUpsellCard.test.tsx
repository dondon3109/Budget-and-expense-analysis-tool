import { fireEvent, render, screen } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";

import { MonthlyReportUpsellCard } from "./MonthlyReportUpsellCard";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
}));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("@/auth/session-state", () => ({
  useSessionSnapshot: () => ({ subject: "user-1" }),
}));

describe("MonthlyReportUpsellCard", () => {
  beforeEach(() => jest.clearAllMocks());

  it("points a Free account to the plans until dismissed", async () => {
    await render(<MonthlyReportUpsellCard />);

    await fireEvent.press(await screen.findByText("See plans"));
    expect(router.push).toHaveBeenCalledWith("/(app)/plan-billing");

    await fireEvent.press(screen.getByLabelText("Dismiss monthly report notice"));
    expect(screen.queryByText("See plans")).toBeNull();
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      "zoption.monthly-report-upsell.dismissed.user-1",
      "true",
    );
  });

  it("stays hidden once dismissed", async () => {
    jest.mocked(SecureStore.getItemAsync).mockResolvedValueOnce("true");
    await render(<MonthlyReportUpsellCard />);

    expect(screen.queryByText("See plans")).toBeNull();
  });
});
