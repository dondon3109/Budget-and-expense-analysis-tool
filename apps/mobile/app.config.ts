import type { ConfigContext, ExpoConfig } from "expo/config";
import { withAndroidManifest, withEntitlementsPlist, type ConfigPlugin } from "expo/config-plugins";

import packageJson from "./package.json";

// package.json is the single source of truth for the release version name;
// the Android versionCode counter below stays the only other hand-picked
// release value.
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function resolveAppVersion(value: unknown): string {
  if (typeof value !== "string" || !VERSION_PATTERN.test(value)) {
    throw new Error("apps/mobile/package.json must provide a valid semver version string.");
  }
  return value;
}

const variants = {
  development: {
    name: "Zoption Dev",
    androidPackage: "site.zoption.android.dev",
    iosBundleIdentifier: "site.zoption.ios.dev",
    scheme: "zoption-dev",
  },
  preview: {
    name: "Zoption Preview",
    androidPackage: "site.zoption.android.preview",
    iosBundleIdentifier: "site.zoption.ios.preview",
    scheme: "zoption-preview",
  },
  production: {
    name: "Zoption Beta",
    androidPackage: "site.zoption.android",
    iosBundleIdentifier: "site.zoption.ios",
    scheme: "zoption",
  },
} as const;

export type AppVariant = keyof typeof variants;

function resolveVariant(value: string | undefined): AppVariant {
  if (value === "preview" || value === "production") return value;
  return "development";
}

function environmentValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * The dev client needs SYSTEM_ALERT_WINDOW for its debug overlay. The
 * permission must not ship in preview/production builds, so strip it from
 * the generated manifest for every non-development variant.
 */
const withDevClientPermissionCleanup: ConfigPlugin = (config) => {
  const variant = resolveVariant(environmentValue(process.env.APP_VARIANT));
  if (variant === "development") {
    return config;
  }
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const permissions = manifest["uses-permission"];
    if (permissions) {
      manifest["uses-permission"] = permissions.filter(
        (permission) => permission.$["android:name"] !== "android.permission.SYSTEM_ALERT_WINDOW",
      );
    }
    return cfg;
  });
};

/**
 * The RN 0.86 template enables OnBackInvokedCallback by default, and with it
 * the system finished the activity instead of popping the native stack -
 * the back button closed the app from any pushed screen. Remove the
 * attribute for every variant so back handling falls to the legacy path
 * that react-native-screens pops correctly.
 */
const withLegacyBackHandling: ConfigPlugin = (config) =>
  withAndroidManifest(config, (cfg) => {
    const application = cfg.modResults.manifest.application?.[0];
    if (application?.$) {
      delete application.$["android:enableOnBackInvokedCallback"];
    }
    return cfg;
  });

/**
 * Permissions merged from native modules (ACCESS_WIFI_STATE from netinfo,
 * CAMERA from expo-image-picker, RECORD_AUDIO from expo-audio) cause aapt2 to
 * imply required hardware features, which blocks installation on devices
 * without them (cellular-only tablets, desktops, Android XR) and triggers
 * Play Console's hardware-availability block. None of these features are
 * required to run Zoption, so mark them optional.
 */
const OPTIONAL_ANDROID_FEATURES = [
  "android.hardware.wifi",
  "android.hardware.camera",
  "android.hardware.camera.autofocus",
  "android.hardware.microphone",
] as const;

const withOptionalHardwareFeatures: ConfigPlugin = (config) =>
  withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const features = manifest["uses-feature"] ?? [];
    for (const name of OPTIONAL_ANDROID_FEATURES) {
      const existing = features.find((entry) => entry.$["android:name"] === name);
      if (existing) {
        existing.$["android:required"] = "false";
      } else {
        features.push({
          $: {
            "android:name": name,
            "android:required": "false",
          },
        });
      }
    }
    manifest["uses-feature"] = features;
    return cfg;
  });

/**
 * expo-notifications' config plugin always writes the `aps-environment` push
 * entitlement, and prebuild applies that plugin whenever the package is
 * installed, listed or not. Server push is Android only for now, so strip the
 * entitlement: iOS signing would otherwise require the Push Notifications
 * capability on every provisioning profile.
 */
const withoutPushEntitlement: ConfigPlugin = (config) =>
  withEntitlementsPlist(config, (cfg) => {
    delete cfg.modResults["aps-environment"];
    return cfg;
  });

export default ({ config }: ConfigContext): ExpoConfig => {
  const appVariant = resolveVariant(environmentValue(process.env.APP_VARIANT));
  const variant = variants[appVariant];
  // Server push needs both: the Firebase file links the Android build to FCM, and the EAS
  // project id scopes its Expo push tokens. Without either, the build has no push and the app
  // never asks Expo for a token (`pushProjectId` in src/features/push/push-registration.ts).
  const googleServicesFile = environmentValue(process.env.GOOGLE_SERVICES_JSON);
  const easProjectId = environmentValue(process.env.EAS_PROJECT_ID);
  const push = googleServicesFile && easProjectId ? { googleServicesFile, easProjectId } : null;

  return {
    ...config,
    name: variant.name,
    slug: "zoption-mobile",
    version: resolveAppVersion(packageJson.version),
    icon: "./assets/zoption-icon.png",
    scheme: variant.scheme,
    userInterfaceStyle: "automatic",
    ios: {
      bundleIdentifier: variant.iosBundleIdentifier,
      supportsTablet: true,
      usesAppleSignIn: false,
      infoPlist: {
        ITSAppUsesNonExemptEncryption: true,
        NSMicrophoneUsageDescription:
          "Zoption records your questions only when you choose voice input. Recordings are sent to Zoption for transcription and are not stored.",
      },
    },
    android: {
      package: variant.androidPackage,
      versionCode: 20370,
      allowBackup: false,
      // Keep the activity height stable when the keyboard opens. Android pans
      // the focused field into view instead of reflowing the whole screen.
      // Chat screens (assistant, support) and the transaction editor switch to
      // resize only while their react-native-keyboard-controller views are mounted.
      softwareKeyboardLayoutMode: "pan",
      // Predictive back is disabled: with enableOnBackInvokedCallback the
      // system finished the activity instead of popping the native stack,
      // closing the app whenever the user pressed back from a pushed screen.
      predictiveBackGestureEnabled: false,
      // Play asks for a declaration and demo video whenever the bundle holds a
      // foreground service permission. WorkManager (via expo-background-task)
      // merges FOREGROUND_SERVICE in from its library manifest, although
      // background sync runs as plain periodic work and never calls
      // setForeground. Removing these in the merged manifest keeps them out.
      blockedPermissions: [
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "android.permission.FOREGROUND_SERVICE_MICROPHONE",
      ],
      ...(push ? { googleServicesFile: push.googleServicesFile } : {}),
    },
    plugins: [
      "expo-router",
      [
        "expo-splash-screen",
        {
          backgroundColor: "#0c1512",
          image: "./assets/zoption-icon.png",
          imageWidth: 180,
          dark: { backgroundColor: "#080b0a" },
        },
      ],
      [
        "expo-font",
        {
          fonts: [
            "./assets/fonts/BricolageGrotesque-SemiBold.ttf",
            "./assets/fonts/BricolageGrotesque-Bold.ttf",
          ],
        },
      ],
      ["expo-sqlite", { useSQLCipher: true }],
      [
        "expo-image-picker",
        {
          cameraPermission:
            "Zoption uses the camera to scan receipts and to attach pictures to transactions.",
        },
      ],
      ["expo-secure-store", { configureAndroidBackup: true }],
      // Adds USE_BIOMETRIC on Android and the Face ID usage string on iOS for app lock.
      [
        "expo-local-authentication",
        { faceIDPermission: "Zoption uses Face ID to unlock the app when you turn it on." },
      ],
      // Registered before expo-notifications: its entitlement mod must run after
      // that plugin's, and mods of one type run in reverse registration order.
      withoutPushEntitlement as unknown as [string, unknown],
      // The daily reminder's Android status bar icon must be a white silhouette;
      // without one Android draws the full-colour launcher icon as a blank square.
      ["expo-notifications", { icon: "./assets/zoption-notification-icon.png", color: "#0a7556" }],
      [
        "expo-audio",
        {
          // Spoken replies play only while the app is open, so the media
          // playback foreground service and its FOREGROUND_SERVICE permissions
          // stay out; Play requires a declaration and demo video for them.
          enableBackgroundPlayback: false,
          microphonePermission:
            "Zoption records your questions only when you choose voice input. Recordings are sent to Zoption for transcription and are not stored.",
        },
      ],
      // Function plugins are supported at runtime; the ExpoConfig plugin
      // element type just does not model them.
      withDevClientPermissionCleanup as unknown as [string, unknown],
      withLegacyBackHandling as unknown as [string, unknown],
      withOptionalHardwareFeatures as unknown as [string, unknown],
      // Local config plugin: rewrites android/app/build.gradle after every
      // prebuild so release builds sign with the permanent Zoption key
      // (gitignored keystore.properties or CI env vars) instead of the
      // debug keystore. See apps/mobile/plugins/with-android-release-signing.js.
      "./plugins/with-android-release-signing",
      // Local config plugin: generates the native home-screen mic widget
      // (RemoteViews AppWidget + voice capture activity, no new dependencies).
      // See apps/mobile/plugins/with-android-mic-widget.js.
      "./plugins/with-android-mic-widget",
      // Uploads each release build's Hermes source map to PostHog Error
      // Tracking so crash frames resolve to file, function, and line. Only the
      // Android Play Bundle workflow sets POSTHOG_UPLOAD_SOURCE_MAPS, after it installs
      // posthog-cli with credentials; without them the upload step would fail
      // a local release build.
      ...(environmentValue(process.env.POSTHOG_UPLOAD_SOURCE_MAPS) === "1"
        ? [
            ["posthog-react-native/expo", { patchMainActivityNewIntent: false }] as [
              string,
              unknown,
            ],
          ]
        : []),
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      appVariant,
      ...(push ? { eas: { projectId: push.easProjectId } } : {}),
    },
  };
};
