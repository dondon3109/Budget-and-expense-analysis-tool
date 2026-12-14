import { accountRecipient } from "../account-email";
import type { AssistantProvider } from "../assistant/provider";
import { consumeAiUsage } from "../db/billing-usage";
import { monthlyReportRepository, type MonthlyReportRepository } from "../db/monthly-reports";
import { providerRegistry } from "../provider-registry";
import { createResendSender, ResendError } from "../resend";
import type { Bindings, EmailSender } from "../types";
import { generateAnalysis } from "./analysis";
import { renderMonthlyReportEmail, type MonthlyReportLinks } from "./email";
import { isReportWindow, previousReportPeriod } from "./period";
import { loadMonthlyReportSummary } from "./summary";

export interface MonthlyReportSweepResult {
  checked: number;
  /** Every email sent, Free samples included. */
  sent: number;
  samples: number;
  /** Sent without the AI section: the AI pool was used up, the assistant is off, or it failed. */
  plain: number;
  skipped: number;
  failed: number;
}

interface Dependencies {
  repository?: MonthlyReportRepository;
  sender?: EmailSender;
  fetcher?: typeof fetch;
  /** Defaults to the assistant's active provider, so the report uses the same model. */
  provider?: (env: Bindings) => Promise<AssistantProvider>;
  consumeAi?: (env: Bindings, tenantId: string) => Promise<void>;
}

function reportLinks(env: Bindings, token: string): MonthlyReportLinks | null {
  const configured = env.WEB_APP_URL?.trim();
  if (!configured) return null;
  try {
    // The token rides in the fragment, so it never reaches a server log or a Referer header.
    const unsubscribe = new URL("/email/monthly-report/unsubscribe", configured);
    unsubscribe.hash = token;
    const upgrade = new URL("/app/settings", configured);
    upgrade.hash = "plan-and-billing";
    return {
      appUrl: new URL("/app", configured).href,
      upgradeUrl: upgrade.href,
      unsubscribeUrl: unsubscribe.href,
    };
  } catch {
    return null;
  }
}

/** Missing configuration is not a delivery failure: the sweep waits instead of spending attempts. */
function emailConfigured(env: Bindings, injectedSender?: EmailSender): boolean {
  return Boolean(
    (injectedSender || env.RESEND_API_KEY?.trim()) &&
    env.EMAIL_FROM?.trim() &&
    env.WEB_APP_URL?.trim() &&
    env.SUPABASE_URL?.trim() &&
    env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );
}

function errorCode(error: unknown): string {
  if (error instanceof ResendError) return `email_provider_${error.providerStatus}`;
  if (error instanceof Error && error.message.startsWith("monthly_report_")) return error.message;
  return error instanceof Error ? error.name : "unknown_error";
}

export function createMonthlyReportService(injected: Dependencies = {}) {
  const repository = injected.repository ?? monthlyReportRepository;
  const consumeAi = injected.consumeAi ?? consumeAiUsage;
  const resolveProvider =
    injected.provider ??
    (async (env: Bindings) => (await providerRegistry.getAssistantProvider(env)).provider);

  /**
   * The AI read of the month, or null to send the plain report. One unit is drawn from the
   * workspace's monthly AI pool first, like every other AI request; a full pool means no AI.
   */
  async function analysisFor(
    env: Bindings,
    tenantId: string,
    summary: Parameters<typeof generateAnalysis>[2],
  ): Promise<string | null> {
    if (env.ASSISTANT_ENABLED !== "true") return null;
    try {
      await consumeAi(env, tenantId);
      return await generateAnalysis(env, await resolveProvider(env), summary);
    } catch (error) {
      console.warn(
        JSON.stringify({
          message: "Monthly report analysis skipped",
          errorCode: error instanceof Error ? error.name : "unknown_error",
        }),
      );
      return null;
    }
  }

  return {
    /**
     * Sends last month's report to up to `limit` workspaces: Budget and Pro ones that turned it
     * on, and Free ones due their yearly sample. Runs only in the first days of a Manila month;
     * each workspace is claimed, built, and sent on its own, so one bad workspace (a failed query,
     * a SUM overflow) never stops the others.
     */
    async sendDue(
      env: Bindings,
      limit: number,
      now = new Date(),
    ): Promise<MonthlyReportSweepResult> {
      const result: MonthlyReportSweepResult = {
        checked: 0,
        sent: 0,
        samples: 0,
        plain: 0,
        skipped: 0,
        failed: 0,
      };
      if (!isReportWindow(now) || !emailConfigured(env, injected.sender)) return result;

      const period = previousReportPeriod(now);
      const due = await repository.due(env, period, now, limit);
      for (const { tenantId, kind } of due) {
        result.checked += 1;
        if (!(await repository.claim(env, tenantId, period.month, kind, now))) continue;
        try {
          const summary = await loadMonthlyReportSummary(env, tenantId, period);
          if (summary.entryCount === 0) {
            await repository.finish(env, tenantId, period.month, { status: "skipped" }, now);
            result.skipped += 1;
            continue;
          }
          const links = reportLinks(env, await repository.unsubscribeToken(env, tenantId));
          if (!links) throw new Error("monthly_report_links_unavailable");
          const recipient = await accountRecipient(env, tenantId, injected.fetcher);
          if (!recipient) throw new Error("monthly_report_recipient_unavailable");
          // Checked before the AI analysis, so a test account spends no AI usage either.
          if (recipient.kind === "test_account") {
            await repository.finish(env, tenantId, period.month, { status: "skipped" }, now);
            result.skipped += 1;
            continue;
          }

          const analysis = await analysisFor(env, tenantId, summary);
          const email = renderMonthlyReportEmail(summary, analysis, links, kind);
          const sender = injected.sender ?? createResendSender(env.RESEND_API_KEY ?? "");
          await sender.send({
            to: recipient.email,
            from: { email: env.EMAIL_FROM!.trim(), name: "Zoption" },
            ...email,
            headers: { "List-Unsubscribe": `<${links.unsubscribeUrl}>` },
          });
          const analysisKind = analysis ? "ai" : "plain";
          await repository.finish(
            env,
            tenantId,
            period.month,
            { status: "sent", analysis: analysisKind },
            now,
          );
          result.sent += 1;
          if (kind === "sample") result.samples += 1;
          if (!analysis) result.plain += 1;
        } catch (error) {
          result.failed += 1;
          console.error(
            JSON.stringify({ message: "Monthly report failed", errorCode: errorCode(error) }),
          );
          await repository
            .finish(env, tenantId, period.month, { status: "failed" }, now)
            .catch(() => undefined);
        }
      }
      return result;
    },
  };
}

export const monthlyReportService = createMonthlyReportService();
