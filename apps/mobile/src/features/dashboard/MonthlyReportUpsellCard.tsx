import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useSessionSnapshot } from "@/auth/session-state";
import { withTapSound } from "@/features/sounds/sound-effects";
import { Button, Card } from "@/ui/components";
import { useZoptionTheme } from "@/ui/theme-provider";
import { spacing, typography } from "@/ui/tokens";

function dismissStorageKey(subject: string | null): string {
  return `zoption.monthly-report-upsell.dismissed.${subject ?? "default"}`;
}

/**
 * Tells a Free account that the monthly report email comes with Budget and Pro. The parent shows
 * it only once the plan reads Free; it hides until the dismissal is read, and for good once closed
 * (persisted per account).
 */
export function MonthlyReportUpsellCard() {
  const theme = useZoptionTheme();
  const { subject } = useSessionSnapshot();
  const storageKey = dismissStorageKey(subject);
  const [status, setStatus] = useState<"loading" | "visible" | "dismissed">("loading");

  useEffect(() => {
    let active = true;
    setStatus("loading");
    void SecureStore.getItemAsync(storageKey)
      .catch(() => null)
      .then((value) => {
        if (active) setStatus(value === "true" ? "dismissed" : "visible");
      });
    return () => {
      active = false;
    };
  }, [storageKey]);

  const dismiss = () => {
    setStatus("dismissed");
    void SecureStore.setItemAsync(storageKey, "true").catch(() => undefined);
  };

  if (status !== "visible") return null;

  return (
    <Card accessibilityLabel="Monthly spending report">
      <View style={styles.header}>
        <Text
          accessibilityRole="header"
          style={[typography.headline, styles.title, { color: theme.colors.text }]}
        >
          Get a spending report every month
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss monthly report notice"
          hitSlop={8}
          onPress={withTapSound(dismiss)}
        >
          <MaterialCommunityIcons name="close" size={20} color={theme.colors.textMuted} />
        </Pressable>
      </View>
      <Text style={[typography.caption, styles.body, { color: theme.colors.textMuted }]}>
        Zoption Budget and Pro email you last month&apos;s totals, top categories, and a short
        AI-written read in the first days of each month. On Free you get one sample a year.
      </Text>
      <Button size="compact" onPress={() => router.push("/(app)/plan-billing")}>
        See plans
      </Button>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { flex: 1 },
  body: { marginVertical: spacing.sm },
});
