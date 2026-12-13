import type {
  BillingRepository,
  BillingSubscriptionApplyOutcome,
  BillingSubscriptionEvent,
} from "../db/billing";
import type { Bindings } from "../types";
import { configuredPlan } from "./plan-ids";

const POSTHOG_US_HOST = "https://us.i.posthog.com";
const POSTHOG_CAPTURE_TIMEOUT_MS = 2_000;

export const BILLING_SUBSCRIPTION_EVENT = "billing_subscription_updated";

interface BillingAnalyticsDependencies {
  captureTimeoutMs?: number;
  fetcher?: typeof fetch;
  randomUuid?: () => string;
}

/**
 * Production only, so preview and local webhooks never count as revenue. It reuses the AI
 * observability project token and host; `POSTHOG_AI_ENVIRONMENT` names the deployed environment.
 */
function projectToken(env: Bindings): string | undefined {
  if (env.POSTHOG_AI_ENVIRONMENT !== "production") return undefined;
  if (env.POSTHOG_HOST?.trim() !== POSTHOG_US_HOST) return undefined;
  return env.POSTHOG_PROJECT_TOKEN?.trim() || undefined;
}

/**
 * The PostHog properties for one applied subscription change. The server cannot see whether the
 * subscriber allowed analytics, so the event is never tied to a person: a random distinct id, no
 * person profile, no GeoIP, and no provider ids, amounts, or emails. It counts plan changes only.
 */
export function billingEventProperties(
  env: Bindings,
  event: BillingSubscriptionEvent,
  distinctId: string,
): Record<string, string | boolean | null> & { distinct_id: string } {
  const plan = configuredPlan(env, event.provider, event.providerPlanId);
  return {
    distinct_id: distinctId,
    $process_person_profile: false,
    $geoip_disable: true,
    $ip: "0.0.0.0",
    provider: event.provider,
    provider_event_type: event.type,
    plan: plan?.plan ?? null,
    interval: plan?.interval ?? event.interval,
    status: event.status,
    cancel_at_period_end: event.cancelAtPeriodEnd,
    revocation: event.revocation === true,
  };
}

/** Best-effort: a failed or slow capture never changes the webhook's answer. */
export async function captureBillingEvent(
  env: Bindings,
  event: BillingSubscriptionEvent,
  dependencies: BillingAnalyticsDependencies = {},
): Promise<void> {
  const token = projectToken(env);
  if (!token) return;

  const randomUuid = dependencies.randomUuid ?? crypto.randomUUID.bind(crypto);
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort("posthog_capture_timeout"),
    dependencies.captureTimeoutMs ?? POSTHOG_CAPTURE_TIMEOUT_MS,
  );
  try {
    await (dependencies.fetcher ?? fetch)(`${POSTHOG_US_HOST}/batch/`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: token,
        batch: [
          {
            event: BILLING_SUBSCRIPTION_EVENT,
            timestamp: event.occurredAt,
            properties: billingEventProperties(env, event, randomUuid()),
          },
        ],
      }),
      signal: controller.signal,
    });
  } catch {
    // Billing analytics is best-effort and must never fail a webhook.
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Applies a provider subscription event and, when it changed the stored subscription, records the
 * change in PostHog. Duplicate and stale deliveries are not counted twice. `defer` runs the capture
 * after the response where the Worker allows it, so PostHog never slows a webhook answer.
 */
export async function applySubscriptionEventAndRecord(
  repository: BillingRepository,
  env: Bindings,
  defer: (work: Promise<void>) => Promise<void>,
  event: BillingSubscriptionEvent,
): Promise<BillingSubscriptionApplyOutcome> {
  const outcome = await repository.applySubscriptionEvent(env, event);
  if (outcome === "applied") await defer(captureBillingEvent(env, event));
  return outcome;
}
