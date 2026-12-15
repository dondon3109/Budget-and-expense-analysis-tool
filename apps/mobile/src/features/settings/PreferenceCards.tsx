import { Text } from "react-native";

import { useThemeStore } from "@/stores/theme-store";
import { useVoiceLanguageStore, VOICE_LANGUAGES } from "@/stores/voice-language-store";
import { CollapsibleCard, MenuGroup } from "@/ui/components";
import { ThemePicker, themePreferenceLabel } from "@/ui/theme-picker";
import { useZoptionTheme } from "@/ui/theme-provider";
import { typography } from "@/ui/tokens";
import { VoiceLanguagePicker } from "@/ui/voice-language-picker";
import { GoalSettingsCard } from "@/features/primary-goal/GoalSettingsCard";
import { MoneyPreferencesCard } from "@/features/primary-goal/MoneyPreferencesCard";
import { PetSettingsCard } from "@/features/pet/PetSettingsCard";
import { UsageAnalyticsCard } from "@/features/usage-analytics/UsageAnalytics";
import { DailyReminderCard } from "./DailyReminderCard";
import { MonthlyReportCard } from "./MonthlyReportCard";
import { ReduceMotionCard } from "./ReduceMotionCard";
import { SoundEffectsCard } from "./SoundEffectsCard";
import { WorkspaceCurrencyCard } from "./WorkspaceCurrencyCard";

/** Currency, goal, money habits, theme, voice language, daily reminder, monthly report email, pet, sound, motion, and usage analytics pickers as one group, each folded to its current choice until opened. */
export function PreferenceCards() {
  const theme = useZoptionTheme();
  const themePreference = useThemeStore((state) => state.preference);
  const voiceLanguage = useVoiceLanguageStore((state) => state.language);
  const voiceLanguageLabel =
    VOICE_LANGUAGES.find((option) => option.code === voiceLanguage)?.label ?? "Auto";
  return (
    <MenuGroup title="Preferences">
      <WorkspaceCurrencyCard />
      <GoalSettingsCard />
      <MoneyPreferencesCard />
      <CollapsibleCard
        title="Theme"
        summary={themePreferenceLabel(themePreference)}
        icon="palette-outline"
      >
        <ThemePicker />
      </CollapsibleCard>
      <CollapsibleCard
        title="Voice language"
        summary={voiceLanguageLabel}
        icon="microphone-outline"
      >
        <Text style={[typography.caption, { color: theme.colors.textMuted }]}>
          Choose your default voice language for AI assistant voice chats and transaction voice
          entry. Auto mode automatically detects English and Tagalog.
        </Text>
        <VoiceLanguagePicker />
      </CollapsibleCard>
      <DailyReminderCard />
      <MonthlyReportCard />
      <PetSettingsCard />
      <SoundEffectsCard />
      <ReduceMotionCard />
      <UsageAnalyticsCard />
    </MenuGroup>
  );
}
