import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";
import { Linking, Platform } from "react-native";
import { z } from "zod";

export const PLAY_PACKAGE = "site.zoption.android";
export const PLAY_UPDATE_CHECK_COOLDOWN_MS = 60 * 60 * 1000;
export const DISMISSED_PLAY_UPDATE_KEY = "zoption.play-update.dismissed-version-code";

const nativePlayUpdateResultSchema = z.discriminatedUnion("available", [
  z.object({ available: z.literal(false) }).strict(),
  z
    .object({
      available: z.literal(true),
      availableVersionCode: z.number().int().positive(),
    })
    .strict(),
]);

interface PlayUpdatesNativeModule {
  checkForUpdateAsync(): Promise<unknown>;
}

export interface AvailablePlayUpdate {
  availableVersionCode: number;
}

/**
 * Android installs update through the Play Store, so its listing is the update destination.
 * `market://` opens the Play Store app; the web listing covers a phone without it.
 */
export async function openPlayListing(): Promise<void> {
  try {
    await Linking.openURL(`market://details?id=${PLAY_PACKAGE}`);
  } catch {
    await Linking.openURL(`https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}`);
  }
}

/**
 * Queries Google Play on Android for an update newer than the installed build.
 * Returns null on iOS, in builds without the native module, or when no update is available.
 */
export async function checkForPlayUpdate(): Promise<AvailablePlayUpdate | null> {
  if (Platform.OS !== "android") return null;
  const nativeModule = requireOptionalNativeModule<PlayUpdatesNativeModule>("ZoptionPlayUpdates");
  if (!nativeModule) return null;
  try {
    const raw = await nativeModule.checkForUpdateAsync();
    const parsed = nativePlayUpdateResultSchema.safeParse(raw);
    if (!parsed.success || !parsed.data.available) return null;
    return { availableVersionCode: parsed.data.availableVersionCode };
  } catch {
    return null;
  }
}

export interface PlayUpdateDismissal {
  versionCode: number;
  /** Consecutive "Not now" taps for this versionCode. */
  count: number;
}

/** Consecutive "Not now" taps on one versionCode before the prompt stops asking about it. */
export const PLAY_UPDATE_NOT_NOW_LIMIT = 2;

/**
 * Stored as `<versionCode>:<count>`. A bare `<versionCode>` comes from builds that silenced a
 * version after one "Not now", and reads as a single tap so those users are asked once more.
 */
export async function readPlayUpdateDismissal(): Promise<PlayUpdateDismissal | null> {
  try {
    const raw = await SecureStore.getItemAsync(DISMISSED_PLAY_UPDATE_KEY);
    if (!raw) return null;
    const [versionPart, countPart = "1"] = raw.split(":");
    const versionCode = Number(versionPart);
    const count = Number(countPart);
    if (!Number.isInteger(versionCode) || versionCode <= 0) return null;
    if (!Number.isInteger(count) || count <= 0) return null;
    return { versionCode, count };
  } catch {
    return null;
  }
}

/** Counts a "Not now" tap; a tap on a different versionCode starts the count over. */
export async function recordPlayUpdateNotNow(versionCode: number): Promise<void> {
  if (!Number.isInteger(versionCode) || versionCode <= 0) return;
  const previous = await readPlayUpdateDismissal();
  const count = previous?.versionCode === versionCode ? previous.count + 1 : 1;
  await SecureStore.setItemAsync(DISMISSED_PLAY_UPDATE_KEY, `${versionCode}:${count}`).catch(
    () => undefined,
  );
}

/** "Update" breaks a run of "Not now" taps, so the count starts over. */
export async function clearPlayUpdateDismissal(): Promise<void> {
  await SecureStore.deleteItemAsync(DISMISSED_PLAY_UPDATE_KEY).catch(() => undefined);
}

/**
 * Stops prompting for a versionCode after PLAY_UPDATE_NOT_NOW_LIMIT consecutive "Not now" taps,
 * and for the rest of the launch after any answer so returning from the Play Store or a single
 * "Not now" does not immediately re-open the dialog.
 */
export function shouldPromptForPlayUpdate(input: {
  availableVersionCode: number;
  dismissal: PlayUpdateDismissal | null;
  sessionDismissedVersion: number | null;
}): boolean {
  if (
    input.dismissal !== null &&
    input.dismissal.count >= PLAY_UPDATE_NOT_NOW_LIMIT &&
    input.availableVersionCode <= input.dismissal.versionCode
  ) {
    return false;
  }
  if (
    input.sessionDismissedVersion !== null &&
    input.availableVersionCode <= input.sessionDismissedVersion
  ) {
    return false;
  }
  return true;
}

export function shouldRunPlayUpdateCheck(input: {
  lastCheckedAt: number;
  now: number;
  cooldownMs?: number;
}): boolean {
  if (input.lastCheckedAt <= 0) return true;
  return input.now - input.lastCheckedAt >= (input.cooldownMs ?? PLAY_UPDATE_CHECK_COOLDOWN_MS);
}
