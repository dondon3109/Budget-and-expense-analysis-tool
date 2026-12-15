const { withNativeWind } = require("nativewind/metro");
const { getPostHogExpoConfig } = require("posthog-react-native/metro");

// Expo's default config plus a debug id stamped into every bundle, which ties
// a crash's frames to the source map uploaded for that build.
const config = getPostHogExpoConfig(__dirname);

// Expo's default leaves inlineRequires off, which evaluates every module
// reachable from the entry before the first frame draws. Inlining moves each
// require to its point of use, so a cold start only evaluates what the first
// screen touches. Side-effect imports (react-native-gesture-handler, the
// NativeWind stylesheet, the module-scope TaskManager.defineTask) stay eager
// because they have no binding to inline.
config.transformer.getTransformOptions = async () => ({
  transform: {
    experimentalImportSupport: true,
    inlineRequires: true,
  },
});

// The offline 3D pet page (assets/pet3d/pet3d.html) ships as an asset, read at runtime and handed
// to its WebView as a string (src/features/pet/pet3d-page.ts).
config.resolver.assetExts.push("html");

module.exports = withNativeWind(config, { input: "./src/styles/global.css" });
