import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { router } from "expo-router";

import { MoreScreen } from "./MoreScreen";
import { useSessionSnapshot, type SignOutOptions } from "@/auth/session-state";
import { UnsyncedChangesError } from "@/auth/sign-out-policy";
import { isDevelopmentAppVariant } from "@/config/app-variant";
import { useLocalWorkspaceStats } from "@/db/local-workspace-state";
import { useActiveWorkspace } from "@/features/family/active-workspace";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

jest.mock("@react-native-community/netinfo", () => ({
  useNetInfo: () => ({ isInternetReachable: true, isConnected: true }),
}));

jest.mock("@/auth/session-state", () => ({ useSessionSnapshot: jest.fn() }));
jest.mock("@/features/family/active-workspace", () => ({
  useActiveWorkspace: jest.fn(() => ({ family: null, families: [], synced: [], writable: true })),
}));
jest.mock("@/auth/plan-state", () => ({
  usePlan: () => ({ plan: "free", status: "ready", retry: jest.fn() }),
}));
jest.mock("@/config/app-variant", () => ({ isDevelopmentAppVariant: jest.fn(() => false) }));
jest.mock("@/db/demo-seed", () => ({ seedDummyWorkspaceData: jest.fn() }));
jest.mock("@/db/local-workspace-state", () => ({
  useLocalWorkspace: () => ({ workspace: { schemaVersion: 12, database: {} } }),
  useLocalWorkspaceStats: jest.fn(),
}));
jest.mock("@/sync/sync-state", () => ({
  useSyncState: () => ({ status: "synced", message: null, retry: jest.fn() }),
}));
// The cards own their stores and native modules; this suite covers the screen's own flows.
jest.mock("@/features/settings/PreferenceCards", () => ({ PreferenceCards: () => null }));
jest.mock("@/config/app-version", () => ({
  appVersionInfo: () => ({ version: "0.2.64-beta", build: "20364", source: "Google Play" }),
}));

const signOut = jest.fn<Promise<void>, [SignOutOptions]>();

function withLocalChanges(unsyncedOperationCount: number, unresolvedConflictCount: number): void {
  jest.mocked(useLocalWorkspaceStats).mockReturnValue({
    stats: {
      accountCount: 1,
      categoryCount: 1,
      transactionCount: 1,
      unsyncedOperationCount,
      unresolvedConflictCount,
    },
    error: null,
  });
}

describe("MoreScreen sign out", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    signOut.mockResolvedValue(undefined);
    jest.mocked(isDevelopmentAppVariant).mockReturnValue(false);
    jest.mocked(useActiveWorkspace).mockReturnValue({
      family: null,
      families: [],
      synced: [],
      writable: true,
    } as unknown as ReturnType<typeof useActiveWorkspace>);
    jest
      .mocked(useSessionSnapshot)
      .mockReturnValue({ signOut } as unknown as ReturnType<typeof useSessionSnapshot>);
  });

  it("signs out without discarding when everything is synchronized", async () => {
    withLocalChanges(0, 0);
    await render(<MoreScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.getByText("Sign out of Zoption?")).toBeTruthy();

    await fireEvent.press(screen.getAllByRole("button", { name: "Sign out" }).at(-1)!);
    await waitFor(() => expect(signOut).toHaveBeenCalledWith({ discardUnsyncedChanges: false }));
  });

  it("warns and discards when local changes or conflicts are unsynchronized", async () => {
    withLocalChanges(2, 1);
    await render(<MoreScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.getByText("Discard local changes?")).toBeTruthy();
    expect(screen.getByText(/^3 local changes have not been safely synchronized\./)).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Discard and sign out" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledWith({ discardUnsyncedChanges: true }));
  });

  it("shows the sign-out failure", async () => {
    withLocalChanges(0, 0);
    signOut.mockRejectedValueOnce(new Error("Network unavailable."));
    await render(<MoreScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    await fireEvent.press(screen.getAllByRole("button", { name: "Sign out" }).at(-1)!);

    expect(await screen.findByText("Network unavailable.")).toBeTruthy();
  });

  it("shows the demo data generator only in development builds", async () => {
    withLocalChanges(0, 0);
    const { unmount } = await render(<MoreScreen />);
    expect(screen.queryByText("Demo data")).toBeNull();
    await unmount();

    jest.mocked(isDevelopmentAppVariant).mockReturnValue(true);
    await render(<MoreScreen />);
    expect(screen.getByText("Demo data")).toBeTruthy();
  });

  it("shows the installed version on the About row and opens the About page", async () => {
    withLocalChanges(0, 0);
    await render(<MoreScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "About Zoption, 0.2.64-beta" }));
    expect(router.push).toHaveBeenCalledWith("/(app)/about");
  });

  it("opens the 50/30/20 calculator from Tools in personal and family workspaces", async () => {
    withLocalChanges(0, 0);
    const { rerender } = await render(<MoreScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "50/30/20 calculator" }));
    expect(router.push).toHaveBeenLastCalledWith("/(app)/budget-calculator");

    jest.mocked(useActiveWorkspace).mockReturnValue({
      family: { id: "fam-1", kind: "family", name: "Home", role: "owner" },
      families: [{ id: "fam-1", kind: "family", name: "Home", role: "owner" }],
      synced: ["fam-1"],
      writable: true,
    } as unknown as ReturnType<typeof useActiveWorkspace>);
    await rerender(<MoreScreen />);
    expect(screen.queryByRole("button", { name: "Savings goals" })).toBeNull();
    expect(screen.getByRole("button", { name: "50/30/20 calculator" })).toBeTruthy();
  });

  it("checks personal and family workspaces and opens discard confirmation on UnsyncedChangesError", async () => {
    withLocalChanges(0, 0);
    jest.mocked(useSessionSnapshot).mockReturnValue({
      subject: "user-1",
      status: "signed-in",
      signOut,
    } as unknown as ReturnType<typeof useSessionSnapshot>);
    jest.mocked(useActiveWorkspace).mockReturnValue({
      family: { id: "fam-2", kind: "family", name: "Home", role: "member" },
      families: [{ id: "fam-2", kind: "family", name: "Home", role: "member" }],
      synced: ["fam-1", "fam-2"],
      writable: true,
    } as unknown as ReturnType<typeof useActiveWorkspace>);

    signOut
      .mockRejectedValueOnce(
        new UnsyncedChangesError({ unsyncedOperationCount: 2, unresolvedConflictCount: 1 }),
      )
      .mockResolvedValueOnce(undefined);

    await render(<MoreScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    await fireEvent.press(screen.getAllByRole("button", { name: "Sign out" }).at(-1)!);

    await waitFor(() =>
      expect(signOut).toHaveBeenNthCalledWith(1, {
        discardUnsyncedChanges: false,
        workspaceSubjects: ["user-1", "user-1#family:fam-1", "user-1#family:fam-2"],
      }),
    );

    expect(await screen.findByText("Discard local changes?")).toBeTruthy();
    expect(screen.getByText(/^3 local changes have not been safely synchronized\./)).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Discard and sign out" }));
    await waitFor(() =>
      expect(signOut).toHaveBeenNthCalledWith(2, {
        discardUnsyncedChanges: true,
        workspaceSubjects: ["user-1", "user-1#family:fam-1", "user-1#family:fam-2"],
      }),
    );
  });
});
