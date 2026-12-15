/**
 * Payload reducers every web surface applies to analytics events before they
 * leave the browser: URLs keep only origin and path, and hosts keep only the host.
 */

// A shared budget link carries the whole budget (category names, amounts, notes,
// the owner's name) in its path, so the segment after `/shared/budget/` never
// leaves the browser.
const SHARED_BUDGET_PAYLOAD = /(\/shared\/budget\/)[^/?#\s"']+/g;

function redactPathPayloads(value: string): string {
  return value.replace(SHARED_BUDGET_PAYLOAD, "$1[redacted]");
}

export function sanitizeAnalyticsUrl(value: string): string {
  const withoutFragment = value.split("#")[0] ?? value;
  const withoutQuery = withoutFragment.split("?")[0] ?? withoutFragment;

  try {
    const url = new URL(withoutQuery);
    return redactPathPayloads(`${url.origin}${url.pathname}`);
  } catch {
    return redactPathPayloads(withoutQuery);
  }
}

/**
 * The SDK nests URLs where the top-level keys below never see them: web vitals
 * carry `$current_url` inside each `$web_vitals_*_event` object, and `$set_once`
 * carries `$initial_current_url`. Every nested string is reduced the same way:
 * an absolute http(s) URL to origin and path, anything else to its text with
 * path payloads redacted.
 */
function sanitizeNestedValue(value: unknown): unknown {
  if (typeof value === "string") {
    return /^https?:\/\//i.test(value) ? sanitizeAnalyticsUrl(value) : redactPathPayloads(value);
  }
  if (Array.isArray(value)) return value.map(sanitizeNestedValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        sanitizeNestedValue(entry),
      ]),
    );
  }
  return value;
}

/**
 * The bare lowercase host of an origin, host or host:port value. Anything that
 * is not a host at all fails closed and is left for the caller to drop.
 */
function sanitizeAnalyticsHost(value: string): string | undefined {
  try {
    return new URL(value.includes("://") ? value : `https://${value}`).host;
  } catch {
    return undefined;
  }
}

export function sanitizeAnalyticsProperties(
  properties: Record<string, unknown>,
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(properties)) {
    // Heatmap points are plain coordinates; their URL keys are reduced below.
    sanitized[key] = key === "$heatmap_data" ? value : sanitizeNestedValue(value);
  }

  // posthog-js attaches $pathname and $host itself, so they need the same
  // reduction as the URLs it builds: a manual pageview cannot know they are there.
  for (const key of ["$current_url", "$referrer", "$pathname"]) {
    const value = sanitized[key];
    if (typeof value === "string" && value.length > 0) sanitized[key] = sanitizeAnalyticsUrl(value);
  }

  // `$$heatmap` keys its click and move points by the raw page href, query included.
  const heatmap = sanitized["$heatmap_data"];
  if (heatmap && typeof heatmap === "object" && !Array.isArray(heatmap)) {
    const merged: Record<string, unknown[]> = {};
    for (const [url, points] of Object.entries(heatmap as Record<string, unknown>)) {
      if (!Array.isArray(points)) continue;
      (merged[sanitizeAnalyticsUrl(url)] ??= []).push(...(points as unknown[]));
    }
    sanitized["$heatmap_data"] = merged;
  }

  const host = sanitized["$host"];
  if (typeof host === "string" && host.length > 0) {
    const normalizedHost = sanitizeAnalyticsHost(host);
    if (normalizedHost) sanitized["$host"] = normalizedHost;
    else delete sanitized["$host"];
  }

  return sanitized;
}
