import { act, render, screen } from "@testing-library/react-native";
import type * as React from "react";
import { AppState, Text, type AppStateStatus } from "react-native";
import * as WebViewModule from "react-native-webview";

import { PET_3D_TIMEOUT_MS, PetModel } from "./PetModel";
import { petEmbedScript, resetPet3DForTests } from "./pet3d-bridge";

jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual<typeof React>("react");
    useEffect(effect, [effect]);
  },
}));

jest.mock("./pet3d-bridge", () => ({
  ...jest.requireActual("./pet3d-bridge"),
  loadPet3DPage: jest.fn(async () => "<html></html>"),
}));

// The automatic stand-in in __mocks__/react-native-webview.js.
const webView = (WebViewModule as unknown as { __webView: unknown }).__webView as {
  injected: string[];
  props: () => {
    onMessage: (event: { nativeEvent: { data: string } }) => void;
    onShouldStartLoadWithRequest: (request: { url: string }) => boolean;
    [key: string]: unknown;
  } | null;
  reset: () => void;
};

const fromPage = async (message: unknown) => {
  const data = typeof message === "string" ? message : JSON.stringify(message);
  await act(async () => webView.props()!.onMessage({ nativeEvent: { data } }));
};

const flat = <Text>flat figure</Text>;
const spinner = () => screen.queryByLabelText("Loading your pet");
let appStateChange: (state: AppStateStatus) => void = () => {};

function Pet(props: Partial<React.ComponentProps<typeof PetModel>>) {
  return (
    <PetModel
      species="pig"
      stage="baby"
      health="healthy"
      color={null}
      size={120}
      still={false}
      {...props}
    >
      {flat}
    </PetModel>
  );
}

describe("PetModel", () => {
  beforeEach(() => {
    webView.reset();
    resetPet3DForTests();
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, handler) => {
      appStateChange = handler as typeof appStateChange;
      return { remove: jest.fn() } as never;
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it("keeps the flat figure for a pet the 3D figure does not draw", async () => {
    await render(<Pet health="sick" />);
    expect(screen.getByText("flat figure")).toBeVisible();
    expect(screen.queryByTestId("pet-webview", { includeHiddenElements: true })).toBeNull();
  });

  it("shows a spinner, never the flat figure, until the first 3D frame", async () => {
    await render(<Pet species="panda" stage="legend" color="pink" />);
    expect(screen.queryByText("flat figure")).not.toBeVisible();
    expect(spinner()).toBeTruthy();
    // Nothing is sent before the page says its script runs.
    expect(webView.injected).toEqual([]);

    await fromPage({ type: "boot" });
    expect(webView.injected).toEqual([
      petEmbedScript({
        type: "show",
        species: "panda",
        stage: "legend",
        color: "pink",
        still: false,
      }),
      petEmbedScript({ type: "pause", paused: false }),
    ]);
    expect(spinner()).toBeTruthy();

    await fromPage({ type: "ready", figure: "panda/legend/pink", ms: 900 });
    expect(spinner()).toBeNull();
    expect(screen.queryByText("flat figure")).not.toBeVisible();
  });

  it("ignores malformed or unknown messages from the page", async () => {
    await render(<Pet />);
    await fromPage("not json");
    await fromPage({ type: "boot", extra: 1 });
    await fromPage({ type: "ready", figure: "pig/baby/original", ms: -1 });
    await fromPage({ type: "navigate", url: "https://example.com" });
    expect(webView.injected).toEqual([]);
    expect(spinner()).toBeTruthy();
  });

  it("plays each new tap in the scene but never replays an older one", async () => {
    const { rerender } = await render(<Pet tap={{ reaction: "happy", id: 3 }} />);
    await fromPage({ type: "boot" });
    expect(webView.injected.some((script) => script.includes("react"))).toBe(false);

    await rerender(<Pet tap={{ reaction: "combo", id: 4 }} />);
    expect(webView.injected.at(-1)).toBe(petEmbedScript({ type: "react", reaction: "combo" }));
  });

  it("follows color, stage, and reduced motion without reloading the page", async () => {
    const { rerender } = await render(<Pet />);
    await fromPage({ type: "boot" });
    await rerender(<Pet stage="juvenile" color="mint" still />);
    expect(webView.injected.at(-1)).toBe(
      petEmbedScript({
        type: "show",
        species: "pig",
        stage: "juvenile",
        color: "mint",
        still: true,
      }),
    );
  });

  it("shows the spinner for a new pet until the page has drawn that pet", async () => {
    const { rerender } = await render(<Pet />);
    await fromPage({ type: "boot" });
    await fromPage({ type: "ready", figure: "pig/baby/original", ms: 700 });
    expect(spinner()).toBeNull();

    await rerender(<Pet species="panda" stage="legend" />);
    expect(spinner()).toBeTruthy();
    expect(screen.queryByText("flat figure")).not.toBeVisible();
    // A late frame of the old figure does not bring the 3D view back.
    await fromPage({ type: "ready", figure: "pig/baby/original", ms: 800 });
    expect(spinner()).toBeTruthy();

    await fromPage({ type: "ready", figure: "panda/legend/original", ms: 6000 });
    expect(spinner()).toBeNull();

    // Reduced motion redraws the same figure and keeps it showing.
    await rerender(<Pet species="panda" stage="legend" still />);
    expect(spinner()).toBeNull();
  });

  it("pauses while the app is in the background", async () => {
    await render(<Pet />);
    await fromPage({ type: "boot" });
    await act(async () => appStateChange("background"));
    expect(webView.injected.at(-1)).toBe(petEmbedScript({ type: "pause", paused: true }));
    await act(async () => appStateChange("active"));
    expect(webView.injected.at(-1)).toBe(petEmbedScript({ type: "pause", paused: false }));
  });

  it("keeps the flat figure for good on a phone without WebGL2", async () => {
    const { unmount } = await render(<Pet />);
    await fromPage({ type: "failed", reason: "webgl" });
    expect(screen.getByText("flat figure")).toBeVisible();
    expect(screen.queryByTestId("pet-webview", { includeHiddenElements: true })).toBeNull();
    await unmount();

    webView.reset();
    await render(<Pet species="panda" />);
    expect(screen.queryByTestId("pet-webview", { includeHiddenElements: true })).toBeNull();
  });

  it("falls back to the flat figure when the page loses its context after drawing", async () => {
    await render(<Pet />);
    await fromPage({ type: "boot" });
    await fromPage({ type: "ready", figure: "pig/baby/original", ms: 700 });
    expect(screen.queryByText("flat figure")).not.toBeVisible();
    await fromPage({ type: "failed", reason: "context-lost" });
    expect(screen.getByText("flat figure")).toBeVisible();
    expect(screen.queryByTestId("pet-webview", { includeHiddenElements: true })).toBeNull();
  });

  it("keeps the 3D figure once drawn, past the load timeout", async () => {
    jest.useFakeTimers();
    try {
      await render(<Pet />);
      await fromPage({ type: "boot" });
      await fromPage({ type: "ready", figure: "pig/baby/original", ms: 700 });
      await act(async () => jest.advanceTimersByTime(PET_3D_TIMEOUT_MS * 2));
      expect(screen.queryByText("flat figure")).not.toBeVisible();
      expect(screen.getByTestId("pet-webview", { includeHiddenElements: true })).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps the flat figure when the page never draws", async () => {
    jest.useFakeTimers();
    try {
      await render(<Pet />);
      await act(async () => jest.advanceTimersByTime(PET_3D_TIMEOUT_MS));
      expect(screen.getByText("flat figure")).toBeVisible();
      expect(screen.queryByTestId("pet-webview", { includeHiddenElements: true })).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("loads only its own page and opens nothing", async () => {
    await render(<Pet />);
    const props = webView.props()!;
    expect(props.onShouldStartLoadWithRequest({ url: "about:blank" })).toBe(true);
    expect(props.onShouldStartLoadWithRequest({ url: "https://example.com/" })).toBe(false);
    expect(props.onShouldStartLoadWithRequest({ url: "file:///data/secrets" })).toBe(false);
    expect(props).toMatchObject({
      source: { html: "<html></html>" },
      originWhitelist: ["*"],
      allowFileAccess: false,
      allowUniversalAccessFromFileURLs: false,
      setSupportMultipleWindows: false,
      javaScriptCanOpenWindowsAutomatically: false,
      domStorageEnabled: false,
      scrollEnabled: false,
      webviewDebuggingEnabled: __DEV__,
    });
  });
});
