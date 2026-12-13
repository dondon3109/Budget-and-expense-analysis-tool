/**
 * Cookieless PostHog for the public site. `site.ts` imports this module only
 * once analytics consent is granted, so a visitor who never consents downloads
 * none of it. Events go to the same-origin `/ingest` proxy
 * (`functions/ingest/[[path]].ts`), which keeps the CSP at `connect-src 'self'`
 * and forwards no client address.
 */
import posthog, { type BeforeSendFn } from "posthog-js";
// web_vitals needs the SDK's web-vitals extension, which it would otherwise download
// at runtime; disable_external_dependency_loading forbids that, so it ships in the bundle.
import "posthog-js/dist/web-vitals";
import { sanitizeAnalyticsProperties } from "@zoption/web-common/analytics-sanitize";
import { readConsentRecord } from "@zoption/web-common/consent-storage";

import { isSiteEvent, SITE_EVENT_NAME, type SiteEvent } from "../lib/siteEvents";
import { isTrackableUrl } from "../lib/trackableUrl";

// Hosts of AI answer engines, so a visit they sent can be told apart from search.
const AI_REFERRER_HOSTS: ReadonlyArray<readonly [host: string, engine: string]> = [
  ["chatgpt.com", "chatgpt"],
  ["chat.openai.com", "chatgpt"],
  ["perplexity.ai", "perplexity"],
  ["claude.ai", "claude"],
  ["gemini.google.com", "gemini"],
  ["copilot.microsoft.com", "copilot"],
  ["chat.deepseek.com", "deepseek"],
  ["meta.ai", "meta_ai"],
  ["you.com", "you"],
];

/** The answer engine a referrer belongs to, or undefined for every other referrer. */
export function aiReferrer(referrer: string): string | undefined {
  let host: string;
  try {
    host = new URL(referrer).hostname;
  } catch {
    return undefined;
  }
  return AI_REFERRER_HOSTS.find(
    ([candidate]) => host === candidate || host.endsWith(`.${candidate}`),
  )?.[1];
}

/**
 * Every outbound event, the SDK's own web vitals included, passes here: it is
 * dropped once the stored consent is gone, and reduced to origin and path otherwise.
 * posthog-js's opt-out is inert under cookieless_mode "always", so this is the real stop.
 */
const gateAndSanitize: BeforeSendFn = (captureResult) => {
  if (!captureResult || readConsentRecord()?.preferences.analytics !== true) return null;
  const properties = sanitizeAnalyticsProperties(
    captureResult.properties,
  ) as typeof captureResult.properties;
  return { ...captureResult, properties };
};

/**
 * Only the public hostnames count. The same production build is also served on
 * its `*.pages.dev` deployment URLs, which operators open to check a release,
 * and those visits would otherwise land in web analytics as real traffic.
 */
export function isProductionHost(hostname: string): boolean {
  return hostname === "zoption.site" || hostname === "www.zoption.site";
}

let initialized = false;

function captureSiteEvent(event: SiteEvent) {
  // A tracked link opens the app in a new tab, but send now in case the visitor closes this one.
  posthog.capture(
    event,
    { $current_url: `${location.origin}${location.pathname}`, source: "site" },
    { send_instantly: true },
  );
}

/**
 * Islands announce events (`announceSiteEvent`), and static links name theirs in
 * `data-site-event`. Both are heard only from here, so nothing is sent before consent;
 * after a revoke, `gateAndSanitize` drops them.
 */
export function listenForSiteEvents() {
  window.addEventListener(SITE_EVENT_NAME, (event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (isSiteEvent(detail)) captureSiteEvent(detail);
  });
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const name = target?.closest<HTMLElement>("[data-site-event]")?.dataset.siteEvent;
    if (isSiteEvent(name)) captureSiteEvent(name);
  });
}

export function startAnalytics(): (() => void) | undefined {
  const key = import.meta.env.PUBLIC_POSTHOG_KEY?.trim();
  if (!key || !isProductionHost(location.hostname)) return undefined;

  if (!initialized) {
    posthog.init(key, {
      // Same-origin proxy only: the CSP allows connect-src 'self' and no PostHog origin.
      api_host: "/ingest",
      ui_host: "https://us.posthog.com",
      cookieless_mode: "always",
      persistence: "memory",
      person_profiles: "never",
      capture_pageview: false,
      capture_pageleave: false,
      autocapture: false,
      // Click and mouse-move points for the landing page only; every page load re-inits.
      capture_heatmaps: location.pathname === "/",
      disable_session_recording: true,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      before_send: gateAndSanitize,
      // Attribution off so the SDK uses the bundled web-vitals flavor (see the import above).
      capture_performance: {
        web_vitals: true,
        web_vitals_allowed_metrics: ["LCP", "CLS", "INP"],
        web_vitals_attribution: false,
      },
    });
    listenForSiteEvents();
    initialized = true;
  }
  posthog.opt_in_capturing();

  if (
    document.body.dataset.trackable === "true" &&
    isTrackableUrl(location.search, location.hash)
  ) {
    const engine = aiReferrer(document.referrer);
    posthog.capture("$pageview", {
      $current_url: `${location.origin}${location.pathname}`,
      source: "site",
      ...(engine ? { ai_referrer: engine } : {}),
    });
  }

  return () => {
    try {
      posthog.opt_out_capturing();
    } catch {
      // Revoking consent must never surface an error to the visitor.
    }
  };
}
