import {
  petEmbedFigure,
  type PetColor,
  type PetEmbedCommand,
  type PetFigureHealth,
  type PetHatchedStage,
  type PetReaction,
  type PetSpecies,
} from "@zoption/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, AppState, StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { useZoptionTheme } from "@/ui/theme-provider";

import {
  canShowPet3D,
  loadPet3DPage,
  markPet3DUnavailable,
  parsePetEmbedEvent,
  petEmbedScript,
} from "./pet3d-bridge";

/** How long the page may take to draw its first frame before the flat figure stays for good. */
export const PET_3D_TIMEOUT_MS = 20_000;

interface PetModelProps {
  species: PetSpecies;
  stage: PetHatchedStage;
  health: PetFigureHealth;
  color: PetColor | null;
  size: number;
  /** One still frame: reduced motion, or a figure that does not move (the pop-up). */
  still: boolean;
  tap?: { reaction: PetReaction; id: number } | null;
  /** The flat SVG figure: shown until the 3D one has drawn, and kept if it cannot. */
  children: ReactNode;
}

/**
 * A hatched pet's figure, like the web's `PetModel`: a healthy pig or panda draws as the web's own
 * live 3D figure (an offline page in a WebView, docs/pet.md), everything else as the flat figure.
 * Like the web, a 3D pet shows no flat figure while it loads (a spinner holds its place instead),
 * so the older flat look never stands in for it; the flat figure shows only if the phone cannot
 * draw it.
 */
export function PetModel({ children, size, health, ...figure }: PetModelProps) {
  const theme = useZoptionTheme();
  const eligible = canShowPet3D(figure.species, health);
  // The figure the page last drew. Each new species, stage, or color takes the page seconds to
  // build, so the spinner shows until the page reports this very figure drawn; the old one must
  // not stand there under the new pet's name.
  const wanted = petEmbedFigure({ ...figure, color: figure.color ?? "original" });
  // Each time the pet becomes eligible (a sick pet heals) the 3D figure loads afresh.
  const [figure3D, setFigure3D] = useState({
    eligible,
    drawn: null as string | null,
    failed: false,
  });
  if (figure3D.eligible !== eligible) setFigure3D({ eligible, drawn: null, failed: false });
  const current = figure3D.eligible === eligible;
  const show3D = eligible && !(current && figure3D.failed);
  const drawn = show3D && current && figure3D.drawn === wanted;
  // The flat figure stays mounted throughout (only hidden while the 3D one loads or shows), so its
  // own native-driven animations never lose the views they run on.
  return (
    <View style={{ width: size, height: size }}>
      <View style={[StyleSheet.absoluteFill, show3D ? { display: "none" } : null]}>{children}</View>
      {show3D && !drawn ? (
        <View style={[StyleSheet.absoluteFill, styles.loading]}>
          <ActivityIndicator
            size="large"
            color={theme.colors.textMuted}
            accessibilityLabel="Loading your pet"
          />
        </View>
      ) : null}
      {show3D ? (
        <PetFigure3D
          {...figure}
          size={size}
          visible={drawn}
          onReady={(drawnFigure) => setFigure3D({ eligible, drawn: drawnFigure, failed: false })}
          onFail={() => setFigure3D({ eligible, drawn: null, failed: true })}
        />
      ) : null}
    </View>
  );
}

function PetFigure3D({
  species,
  stage,
  color,
  size,
  still,
  tap,
  visible,
  onReady,
  onFail,
}: Omit<PetModelProps, "children" | "health"> & {
  visible: boolean;
  onReady: (figure: string) => void;
  onFail: () => void;
}) {
  const webView = useRef<WebView>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const [focused, setFocused] = useState(true);
  const [active, setActive] = useState(AppState.currentState !== "background");
  const playedTap = useRef(tap?.id ?? 0);
  // Failing is for good: the flat figure then stays.
  const failed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mountedAt = useRef(Date.now());
  const paused = !focused || !active;

  // Callbacks read through a ref so a parent re-render never restarts the timeout or the load.
  const handlers = useRef({ onReady, onFail });
  useLayoutEffect(() => {
    handlers.current = { onReady, onFail };
  });
  const fail = useCallback(() => {
    if (failed.current) return;
    failed.current = true;
    clearTimeout(timer.current);
    handlers.current.onFail();
  }, []);
  const drew = useCallback((figure: string) => {
    if (failed.current) return;
    // A page that has drawn once is past the load timeout.
    clearTimeout(timer.current);
    handlers.current.onReady(figure);
  }, []);

  useEffect(() => {
    let live = true;
    loadPet3DPage().then(
      (page) => live && setHtml(page),
      () => live && fail(),
    );
    timer.current = setTimeout(fail, PET_3D_TIMEOUT_MS);
    return () => {
      live = false;
      clearTimeout(timer.current);
    };
  }, [fail]);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setActive(state !== "background"),
    );
    return () => subscription.remove();
  }, []);

  const send = useCallback((command: PetEmbedCommand) => {
    webView.current?.injectJavaScript(petEmbedScript(command));
  }, []);

  useEffect(() => {
    if (booted) send({ type: "show", species, stage, color: color ?? "original", still });
  }, [booted, color, send, species, stage, still]);

  useEffect(() => {
    if (booted) send({ type: "pause", paused });
  }, [booted, paused, send]);

  useEffect(() => {
    // Only taps made after the figure mounted play; an older one must not replay on boot.
    if (!booted || !tap || tap.id === playedTap.current) return;
    playedTap.current = tap.id;
    send({ type: "react", reaction: tap.reaction });
  }, [booted, send, tap]);

  const onMessage = (event: WebViewMessageEvent) => {
    const message = parsePetEmbedEvent(event.nativeEvent.data);
    if (!message) return;
    if (message.type === "boot") setBooted(true);
    else if (message.type === "ready") {
      if (__DEV__)
        console.log(
          `[pet3d] ${message.figure} drawn after ${Date.now() - mountedAt.current}ms (page ${message.ms}ms)`,
        );
      drew(message.figure);
    } else {
      if (message.reason === "webgl") markPet3DUnavailable();
      fail();
    }
  };

  if (html === null) return null;
  return (
    // The flat figure's Pressable around this takes every tap, so the page never sees a touch.
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { opacity: visible ? 1 : 0 }]}
    >
      <WebView
        ref={webView}
        source={{ html }}
        style={{ width: size, height: size, backgroundColor: "transparent" }}
        containerStyle={{ backgroundColor: "transparent" }}
        // Every URL passes the whitelist so the check below decides: one that fails it would be
        // handed to Linking and opened outside the app. Only the page itself (about:blank) loads;
        // no link, redirect, or new window ever navigates.
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={(request) => request.url === "about:blank"}
        onMessage={onMessage}
        onError={fail}
        onRenderProcessGone={fail}
        onContentProcessDidTerminate={fail}
        javaScriptEnabled
        domStorageEnabled={false}
        cacheEnabled={false}
        incognito
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        allowsLinkPreview={false}
        allowsBackForwardNavigationGestures={false}
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        geolocationEnabled={false}
        mediaPlaybackRequiresUserAction
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        textInteractionEnabled={false}
        webviewDebuggingEnabled={__DEV__}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        setBuiltInZoomControls={false}
        setDisplayZoomControls={false}
        hideKeyboardAccessoryView
        automaticallyAdjustContentInsets={false}
        contentInsetAdjustmentBehavior="never"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { alignItems: "center", justifyContent: "center" },
});
