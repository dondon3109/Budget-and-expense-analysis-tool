import type {
  PetColor,
  PetEmbedCommand,
  PetFigureHealth,
  PetHatchedStage,
  PetReaction,
  PetSpecies,
} from "@zoption/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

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
 * The flat figure stays on screen until the first 3D frame is drawn and for good if the phone
 * cannot draw it, so the pet never disappears or flashes.
 */
export function PetModel({ children, size, health, ...figure }: PetModelProps) {
  const eligible = canShowPet3D(figure.species, health);
  // Each time the pet becomes eligible (a sick pet heals) the 3D figure loads afresh.
  const [figure3D, setFigure3D] = useState({ eligible, status: "loading" as Figure3DStatus });
  if (figure3D.eligible !== eligible) setFigure3D({ eligible, status: "loading" });
  const status = figure3D.eligible === eligible ? figure3D.status : "loading";
  const show3D = eligible && status !== "failed";
  // The flat figure stays mounted throughout (only hidden once the 3D one shows), so its own
  // native-driven animations never lose the views they run on.
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[StyleSheet.absoluteFill, show3D && status === "ready" ? { display: "none" } : null]}
      >
        {children}
      </View>
      {show3D ? (
        <PetFigure3D
          {...figure}
          size={size}
          visible={status === "ready"}
          onReady={() => setFigure3D({ eligible, status: "ready" })}
          onFail={() => setFigure3D({ eligible, status: "failed" })}
        />
      ) : null}
    </View>
  );
}

type Figure3DStatus = "loading" | "ready" | "failed";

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
  onReady: () => void;
  onFail: () => void;
}) {
  const webView = useRef<WebView>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const [focused, setFocused] = useState(true);
  const [active, setActive] = useState(AppState.currentState !== "background");
  const playedTap = useRef(tap?.id ?? 0);
  // "ready" can still turn into "failed" (a context lost later), never the other way round.
  const settled = useRef<"ready" | "failed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mountedAt = useRef(Date.now());
  const paused = !focused || !active;

  // Callbacks read through a ref so a parent re-render never restarts the timeout or the load.
  const handlers = useRef({ onReady, onFail });
  useLayoutEffect(() => {
    handlers.current = { onReady, onFail };
  });
  const settle = useCallback((result: "ready" | "failed") => {
    if (settled.current === "failed" || settled.current === result) return;
    settled.current = result;
    clearTimeout(timer.current);
    if (result === "ready") handlers.current.onReady();
    else handlers.current.onFail();
  }, []);

  useEffect(() => {
    let live = true;
    loadPet3DPage().then(
      (page) => live && setHtml(page),
      () => live && settle("failed"),
    );
    timer.current = setTimeout(() => settle("failed"), PET_3D_TIMEOUT_MS);
    return () => {
      live = false;
      clearTimeout(timer.current);
    };
  }, [settle]);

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
          `[pet3d] first 3D frame after ${Date.now() - mountedAt.current}ms (page ${message.ms}ms)`,
        );
      settle("ready");
    } else {
      if (message.reason === "webgl") markPet3DUnavailable();
      settle("failed");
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
        onError={() => settle("failed")}
        onRenderProcessGone={() => settle("failed")}
        onContentProcessDidTerminate={() => settle("failed")}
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
        dataDetectorTypes="none"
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
