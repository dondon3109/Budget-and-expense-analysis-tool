import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { router } from "expo-router";

import { TransactionsScreen } from "./TransactionsScreen";
import { useLocalTransactions, useLocalWorkspace } from "@/db/local-workspace-state";
import type { LocalTransactionItem } from "@/db/view-models";
import { useActiveWorkspace } from "@/features/family/active-workspace";
import { useSyncState } from "@/sync/sync-state";

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
  },
}));

jest.mock("@react-native-community/netinfo", () => ({
  addEventListener: jest.fn(() => () => undefined),
  fetch: jest.fn(async () => ({ isInternetReachable: true, isConnected: true })),
  useNetInfo: () => ({ isInternetReachable: true, isConnected: true }),
}));

jest.mock("@/db/local-workspace-state", () => ({
  useLocalTransactions: jest.fn(),
  useLocalWorkspace: jest.fn(),
}));

jest.mock("@/telemetry/telemetry", () => ({
  telemetry: { capture: jest.fn() },
}));

jest.mock("@/sync/sync-state", () => ({
  useSyncState: jest.fn(),
}));

jest.mock("@/features/family/active-workspace", () => ({
  useActiveWorkspace: jest.fn(() => ({ family: null, writable: true })),
}));

jest.mock("@/auth/session-state", () => ({
  useSessionSnapshot: () => ({ subject: "me" }),
}));

function item(
  id: string,
  amountMinor: number,
  kind: LocalTransactionItem["transaction"]["kind"],
  authorUserId: string | null = null,
): LocalTransactionItem {
  return {
    syncState: "synced",
    authorUserId,
    transaction: {
      id,
      date: "2026-09-15",
      description: id,
      amountMinor,
      currency: "PHP",
      kind,
      categoryId: "category-1",
      categoryName: "Category",
      categoryColor: "#123456",
      accountId: "account-1",
      accountName: "Cash",
      notes: null,
    },
  };
}

describe("TransactionsScreen month totals", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(useLocalWorkspace)
      .mockReturnValue({ workspace: null } as ReturnType<typeof useLocalWorkspace>);
    jest.mocked(useSyncState).mockReturnValue({
      status: "synced",
      message: null,
      retry: jest.fn(),
    });
    jest.mocked(useLocalTransactions).mockReturnValue({
      items: [
        item("salary", 130_000, "income"),
        item("balance-adjustment-for-cash", -120_200, "expense"),
        item("session-and-wifi", -4_000, "expense"),
      ],
      error: null,
      retry: jest.fn(),
    });
  });

  it("names the month figure Net rather than Balance", async () => {
    await render(<TransactionsScreen />);

    expect(screen.getByText("Net")).toBeTruthy();
    expect(screen.queryByText("Balance")).toBeNull();
  });

  it("explains Net and how it differs from the account balance", async () => {
    await render(<TransactionsScreen />);

    expect(screen.queryByText(/Total Balance on Home/)).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "What is Net?" }));

    expect(screen.getByText(/income minus expenses/)).toBeTruthy();
    expect(screen.getByText(/Total Balance on Home/)).toBeTruthy();
    expect(screen.getByText(/balance adjustment counts as income or an expense/i)).toBeTruthy();
  });

  it("switches views from the tabs and keeps the selected tab marked", async () => {
    await render(<TransactionsScreen />);

    await fireEvent.press(screen.getByRole("tab", { name: "Summary" }));
    expect(screen.getByRole("tab", { name: "Summary" }).props.accessibilityState).toEqual({
      selected: true,
    });

    await fireEvent.press(screen.getByRole("tab", { name: "All" }));
    expect(screen.getByText("salary")).toBeTruthy();
  });

  it("orders the tabs All, Monthly, Calendar, Summary", async () => {
    await render(<TransactionsScreen />);

    const labels = screen
      .getAllByRole("tab")
      .map((tab) => within(tab).getByText(/^(All|Monthly|Calendar|Summary)$/).props.children);
    expect(labels).toEqual(["All", "Monthly", "Calendar", "Summary"]);
  });

  it("reads every month in the All view and one month elsewhere", async () => {
    await render(<TransactionsScreen />);

    expect(jest.mocked(useLocalTransactions)).toHaveBeenLastCalledWith("", "all", undefined);
    expect(screen.queryByRole("button", { name: "Previous month" })).toBeNull();

    await fireEvent.press(screen.getByRole("tab", { name: "Monthly" }));
    expect(jest.mocked(useLocalTransactions)).toHaveBeenLastCalledWith(
      "",
      "all",
      expect.stringMatching(/^\d{4}-\d{2}-01$/),
    );
    expect(screen.getByRole("button", { name: "Previous month" })).toBeTruthy();
  });
});

describe("TransactionsScreen select mode", () => {
  const deleteTransaction = jest.fn();
  const retry = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    deleteTransaction.mockResolvedValue(undefined);
    jest.mocked(useSyncState).mockReturnValue({ status: "synced", message: null, retry });
    jest.mocked(useActiveWorkspace).mockReturnValue({
      family: null,
      writable: true,
    } as ReturnType<typeof useActiveWorkspace>);
    jest.mocked(useLocalWorkspace).mockReturnValue({
      workspace: { transactionMutations: { deleteTransaction } },
    } as unknown as ReturnType<typeof useLocalWorkspace>);
    jest.mocked(useLocalTransactions).mockReturnValue({
      items: [item("salary", 130_000, "income"), item("coffee", -4_000, "expense")],
      error: null,
      retry: jest.fn(),
    });
  });

  it("long press starts select mode, and taps toggle instead of opening", async () => {
    await render(<TransactionsScreen />);
    expect(screen.getByRole("button", { name: "Add transaction" })).toBeTruthy();

    await fireEvent(screen.getByRole("button", { name: /^salary,/ }), "longPress");
    expect(screen.getByText("1 selected")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add transaction" })).toBeNull();

    await fireEvent(screen.getByRole("checkbox", { name: /^coffee,/ }), "longPress");
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole("checkbox", { name: /^coffee,/ }));
    await fireEvent.press(screen.getByRole("checkbox", { name: /^salary,/ }));
    expect(screen.queryByText(/selected$/)).toBeNull();
    expect(screen.getByRole("button", { name: "Add transaction" })).toBeTruthy();
  });

  it("deletes the selection after confirming", async () => {
    await render(<TransactionsScreen />);
    await fireEvent(screen.getByRole("button", { name: /^salary,/ }), "longPress");
    await fireEvent.press(screen.getByRole("checkbox", { name: /^coffee,/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Delete 2 selected" }));
    expect(deleteTransaction).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deleteTransaction).toHaveBeenCalledTimes(2));
    expect(deleteTransaction).toHaveBeenCalledWith("salary");
    expect(deleteTransaction).toHaveBeenCalledWith("coffee");
    await waitFor(() => expect(retry).toHaveBeenCalled());
  });

  it("keeps the failed rows selected and shows the error", async () => {
    deleteTransaction.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Blocked"));
    await render(<TransactionsScreen />);
    await fireEvent(screen.getByRole("button", { name: /^salary,/ }), "longPress");
    await fireEvent.press(screen.getByRole("checkbox", { name: /^coffee,/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Delete 2 selected" }));
    await fireEvent.press(screen.getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("Blocked")).toBeTruthy();
    expect(screen.getByText("1 selected")).toBeTruthy();
  });

  it("in a family, lets a member select only their own entries", async () => {
    jest.mocked(useActiveWorkspace).mockReturnValue({
      family: { id: "fam-1", kind: "family", name: "Home", role: "member" },
      writable: true,
    } as ReturnType<typeof useActiveWorkspace>);
    jest.mocked(useLocalTransactions).mockReturnValue({
      items: [item("mine", -4_000, "expense", "me"), item("theirs", -9_000, "expense", "other")],
      error: null,
      retry: jest.fn(),
    });
    await render(<TransactionsScreen />);

    await fireEvent(screen.getByRole("button", { name: /^theirs,/ }), "longPress");
    expect(screen.queryByText(/selected$/)).toBeNull();

    await fireEvent(screen.getByRole("button", { name: /^mine,/ }), "longPress");
    expect(screen.getByText("1 selected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete 1 selected" })).toBeTruthy();
  });

  it("offers no selection where the family takes no changes", async () => {
    jest.mocked(useActiveWorkspace).mockReturnValue({
      family: { id: "fam-1", kind: "family", name: "Home", role: "viewer" },
      writable: false,
    } as ReturnType<typeof useActiveWorkspace>);
    await render(<TransactionsScreen />);

    await fireEvent(screen.getByRole("button", { name: /^salary,/ }), "longPress");
    expect(screen.queryByText(/selected$/)).toBeNull();
  });
});
