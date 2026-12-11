import { useNetInfo } from "@react-native-community/netinfo";
import type { MonthlyReportSettings } from "@zoption/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";

import { getMonthlyReportSettings, updateMonthlyReportSettings } from "@/api/monthly-report";
import { useSessionSnapshot } from "@/auth/session-state";
import { isDummyDevelopmentSubject } from "@/db/demo-seed";
import { Button, CollapsibleCard } from "@/ui/components";
import { useZoptionTheme } from "@/ui/theme-provider";
import { spacing, touchTarget, typography } from "@/ui/tokens";

function summaryFor(settings: MonthlyReportSettings | null): string {
  if (!settings) return "Email";
  if (!settings.paidPlan) return "Budget and Pro";
  return settings.enabled ? "On" : "Off";
}

/**
 * The monthly spending report email, shared with the web: Budget and Pro switch it on or off,
 * Free is told it comes with them. Reading and saving it need a connection.
 */
export function MonthlyReportCard() {
  const theme = useZoptionTheme();
  const session = useSessionSnapshot();
  const netInfo = useNetInfo();
  const [settings, setSettings] = useState<MonthlyReportSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const offline = (netInfo.isInternetReachable ?? netInfo.isConnected) === false;
  const demo = isDummyDevelopmentSubject(session.subject);
  const signedIn = session.status === "signed-in" && !demo;
  const { getAccessToken } = session;

  // A one-off read from the Worker, kept once loaded; nothing here mirrors local state.
  useEffect(() => {
    if (!signedIn || offline || settings) return;
    let active = true;
    void (async () => {
      try {
        const next = await getMonthlyReportSettings({ accessToken: await getAccessToken(false) });
        if (active) setSettings(next);
      } catch (failure) {
        if (active) {
          setError(failure instanceof Error ? failure.message : "The setting could not be read.");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [getAccessToken, offline, settings, signedIn]);

  const toggle = async (enabled: boolean) => {
    setSaving(true);
    setError(null);
    try {
      setSettings(
        await updateMonthlyReportSettings(
          { accessToken: await getAccessToken(false) },
          { enabled },
        ),
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The setting could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const hint = demo
    ? "Not available in the demo workspace."
    : offline
      ? "Connect to the internet to see this setting."
      : null;

  return (
    <CollapsibleCard title="Monthly report" summary={summaryFor(settings)} icon="email-outline">
      {settings && !settings.paidPlan ? (
        <>
          <Text style={[typography.caption, { color: theme.colors.textMuted }]}>
            Monthly report emails come with Zoption Budget and Pro: last month&apos;s totals, top
            categories, and a short AI-written read of the month. On the Free plan you get one
            sample report a year.
          </Text>
          <Button size="compact" onPress={() => router.push("/(app)/plan-billing")}>
            See plans
          </Button>
        </>
      ) : (
        <>
          <Text style={[typography.caption, { color: theme.colors.textMuted }]}>
            Arrives at your account email in the first days of each month with your totals, top
            categories, and a short AI-written read of the month. The AI sees only totals, never
            your notes or descriptions.
          </Text>
          <View style={styles.option}>
            <Text style={[typography.headline, { color: theme.colors.text }]}>
              Email me a monthly report
            </Text>
            <Switch
              accessibilityLabel="Email me a monthly spending report"
              value={settings?.enabled ?? false}
              disabled={!settings || saving || offline}
              onValueChange={(next) => void toggle(next)}
              trackColor={{ true: theme.colors.brand, false: theme.colors.border }}
            />
          </View>
        </>
      )}
      {hint ? (
        <Text style={[typography.caption, { color: theme.colors.textMuted }]}>{hint}</Text>
      ) : null}
      {error ? (
        <Text style={[typography.caption, { color: theme.colors.danger }]}>{error}</Text>
      ) : null}
    </CollapsibleCard>
  );
}

const styles = StyleSheet.create({
  option: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: touchTarget,
    gap: spacing.sm,
  },
});
