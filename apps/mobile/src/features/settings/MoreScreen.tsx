import { router } from "expo-router";

import { openBills } from "@/features/budgets/open-bills";
import { useCallback, useMemo, useState } from "react";
import { Text } from "react-native";

import { useNetInfo } from "@react-native-community/netinfo";
import type { Plan } from "@/api/plan";
import { usePlan } from "@/auth/plan-state";
import { useSessionSnapshot } from "@/auth/session-state";
import { UnsyncedChangesError } from "@/auth/sign-out-policy";
import { isDevelopmentAppVariant } from "@/config/app-variant";
import { appVersionInfo } from "@/config/app-version";
import { seedDummyWorkspaceData } from "@/db/demo-seed";
import { GUEST_SUBJECT } from "@/db/guest-workspace";
import { useLocalWorkspace, useLocalWorkspaceStats } from "@/db/local-workspace-state";
import type { LocalWorkspaceSignOutRisk } from "@/db/workspace";
import { useSyncState } from "@/sync/sync-state";
import { GuestAccountCard } from "@/features/account-prompt/GuestAccountCard";
import { useAccountGate } from "@/features/account-prompt/use-account-gate";
import { useActiveWorkspace } from "@/features/family/active-workspace";
import { familySubject } from "@/features/family/workspace-record";
import { PreferenceCards } from "@/features/settings/PreferenceCards";
import { ConfirmationDialog, MenuGroup, MenuRow } from "@/ui/components";
import { Screen } from "@/ui/screen";
import { useZoptionTheme } from "@/ui/theme-provider";
import { typography } from "@/ui/tokens";

/** The short plan name on the Plan & billing row; nothing until the plan is known. */
function planBadge(plan: Plan | null): string | undefined {
  if (plan === "zoption_pro") return "PRO";
  if (plan === "zoption_budget") return "BUDGET";
  return plan === "free" ? "FREE" : undefined;
}

export function MoreScreen() {
  const demoEnabled = isDevelopmentAppVariant();
  const session = useSessionSnapshot();
  const planState = usePlan();
  const local = useLocalWorkspace();
  const localStats = useLocalWorkspaceStats();
  const theme = useZoptionTheme();
  const { openFeature } = useAccountGate();
  const guest = session.status === "guest";
  // The assistant, imports, goals, debts, subscriptions, and calendar act on personal money only.
  const activeWorkspace = useActiveWorkspace();
  const inFamily = activeWorkspace.family !== null;
  const workspaceSubjects = useMemo(() => {
    if (!session.subject || session.subject === GUEST_SUBJECT) return undefined;
    const familyIds = new Set<string>([
      ...(activeWorkspace.synced ?? []),
      ...(activeWorkspace.families ?? []).map((family) => family.id),
      ...(activeWorkspace.family ? [activeWorkspace.family.id] : []),
    ]);
    return [
      session.subject,
      ...Array.from(familyIds, (familyId) => familySubject(session.subject!, familyId)),
    ];
  }, [activeWorkspace.families, activeWorkspace.family, activeWorkspace.synced, session.subject]);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [discardRisk, setDiscardRisk] = useState<LocalWorkspaceSignOutRisk | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [seedSuccess, setSeedSuccess] = useState(false);

  const handleSeedData = async (): Promise<void> => {
    if (!demoEnabled || !local.workspace || seeding) return;
    setSeeding(true);
    try {
      await seedDummyWorkspaceData(local.workspace.database);
      setSeedSuccess(true);
      setTimeout(() => setSeedSuccess(false), 3000);
    } finally {
      setSeeding(false);
    }
  };

  const localUnsyncedCount =
    (localStats.stats?.unsyncedOperationCount ?? 0) +
    (localStats.stats?.unresolvedConflictCount ?? 0);
  const riskUnsyncedCount = discardRisk
    ? discardRisk.unsyncedOperationCount + discardRisk.unresolvedConflictCount
    : 0;
  const unsyncedCount = Math.max(localUnsyncedCount, riskUnsyncedCount);
  const requiresDiscardConfirmation = unsyncedCount > 0 || discardRisk !== null;

  const confirmSignOut = async (): Promise<void> => {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await session.signOut({
        discardUnsyncedChanges: requiresDiscardConfirmation,
        ...(workspaceSubjects ? { workspaceSubjects } : {}),
      });
    } catch (error) {
      if (error instanceof UnsyncedChangesError) {
        setDiscardRisk(error.risk);
        setConfirmingSignOut(true);
        return;
      }
      setConfirmingSignOut(false);
      setDiscardRisk(null);
      setSignOutError(error instanceof Error ? error.message : "Zoption could not sign you out.");
    } finally {
      setSigningOut(false);
    }
  };

  const netInfo = useNetInfo();
  const isOffline = netInfo.isConnected === false || netInfo.isInternetReachable === false;
  const sync = useSyncState();
  const handleRefresh = useCallback(async () => {
    sync.retry();
    await new Promise((resolve) => setTimeout(resolve, 650));
  }, [sync]);

  return (
    <Screen
      onRefresh={handleRefresh}
      refreshing={sync.status === "syncing"}
      showHeading={false}
      title="More"
    >
      <GuestAccountCard />
      <MenuGroup title="Tools">
        {inFamily ? null : (
          <MenuRow
            icon={isOffline ? "robot-off-outline" : "robot-happy-outline"}
            title="AI Assistant"
            value={isOffline ? "Offline" : undefined}
            onPress={() => openFeature("assistant", "/(app)/assistant")}
          />
        )}
        {/* Starting or joining a family lives in Home's workspace menu. */}
        {inFamily ? (
          <MenuRow
            icon="account-group-outline"
            title="Family settings"
            onPress={() => router.push("/(app)/family")}
          />
        ) : null}
        <MenuRow
          icon="wallet-outline"
          title="Accounts & categories"
          onPress={() => router.push("/(app)/money-setup")}
        />
        {inFamily ? (
          <MenuRow
            icon="delete-restore"
            title="Recently deleted"
            onPress={() => router.push("/(app)/family-deleted")}
          />
        ) : null}
        {inFamily ? null : (
          <>
            <MenuRow
              icon="file-document-outline"
              title="Import transactions"
              onPress={() => openFeature("import", "/(app)/import")}
            />
            <MenuRow
              icon="target"
              title="Savings goals"
              onPress={() => router.push("/(app)/goals")}
            />
            <MenuRow
              icon="credit-card-refund-outline"
              title="Debts"
              onPress={() => router.push("/(app)/debts")}
            />
          </>
        )}
        {/* A family plans its budgets too, so the calculator stays in both workspaces. */}
        <MenuRow
          icon="calculator-variant-outline"
          title="50/30/20 calculator"
          onPress={() => router.push("/(app)/budget-calculator")}
        />
        {inFamily ? null : (
          <>
            <MenuRow icon="calendar-sync-outline" title="Bills" onPress={() => openBills()} />
            <MenuRow
              icon="calendar-month-outline"
              title="Calendar"
              onPress={() => router.push("/(app)/calendar")}
            />
          </>
        )}
      </MenuGroup>

      <PreferenceCards />

      <MenuGroup title="Support">
        <MenuRow
          icon="star-outline"
          title="Plan & billing"
          badge={guest ? undefined : planBadge(planState.plan)}
          onPress={() => openFeature("billing", "/(app)/plan-billing")}
        />
        <MenuRow
          icon="help-circle-outline"
          title="Help & support"
          onPress={() => openFeature("support", "/(app)/support")}
        />
        <MenuRow
          icon="book-open-page-variant-outline"
          title="Tutorials & guides"
          onPress={() => router.push("/(app)/tutorials")}
        />
        <MenuRow
          icon="account-cog-outline"
          title="Account"
          onPress={() => openFeature("account", "/(app)/account")}
        />
        <MenuRow
          icon="information-outline"
          title="About Zoption"
          value={appVersionInfo().version ?? undefined}
          onPress={() => router.push("/(app)/about")}
        />
      </MenuGroup>

      {demoEnabled ? (
        <MenuGroup title="Demo data">
          <MenuRow
            icon={
              seeding
                ? "timer-sand"
                : seedSuccess
                  ? "check-circle-outline"
                  : "database-plus-outline"
            }
            title={seedSuccess ? "Demo data added" : "Add demo data"}
            onPress={() => void handleSeedData()}
          />
        </MenuGroup>
      ) : null}

      <MenuGroup>
        {guest ? (
          <MenuRow
            icon="login"
            title="Sign in or create an account"
            onPress={() => router.push("/(public)/sign-in")}
          />
        ) : (
          <MenuRow
            icon="logout"
            title="Sign out"
            tone="danger"
            disabled={!localStats.stats || signingOut}
            onPress={() => {
              setDiscardRisk(null);
              setSignOutError(null);
              setConfirmingSignOut(true);
            }}
          />
        )}
      </MenuGroup>
      {signOutError ? (
        <Text accessibilityRole="alert" style={[typography.body, { color: theme.colors.danger }]}>
          {signOutError}
        </Text>
      ) : null}
      <Text style={[typography.caption, { color: theme.colors.textMuted, textAlign: "center" }]}>
        Encrypted on this device · schema {local.workspace?.schemaVersion ?? "ready"}
      </Text>

      <ConfirmationDialog
        confirmLabel={requiresDiscardConfirmation ? "Discard and sign out" : "Sign out"}
        destructive={requiresDiscardConfirmation}
        message={
          unsyncedCount > 0
            ? `${unsyncedCount} local change${unsyncedCount === 1 ? " has" : "s have"} not been safely synchronized. Signing out now permanently removes that work from this device.`
            : requiresDiscardConfirmation
              ? "This device has local changes that have not been safely synchronized. Signing out now permanently removes that work from this device."
              : "Your encrypted local copy will be removed from this device. Records already synchronized with Zoption will remain available when you sign in again."
        }
        title={requiresDiscardConfirmation ? "Discard local changes?" : "Sign out of Zoption?"}
        visible={confirmingSignOut}
        onCancel={() => {
          setConfirmingSignOut(false);
          setDiscardRisk(null);
        }}
        onConfirm={() => void confirmSignOut()}
      />
    </Screen>
  );
}
