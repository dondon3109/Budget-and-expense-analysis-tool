import { createAccountDeletionService } from "./account-deletion";
import { createApp } from "./app";
import { recheckGooglePlaySubscriptions } from "./billing/google-play-purchases";
import {
  reconcileDueBillingCheckouts,
  retryRevokedSubscriptionCancels,
} from "./billing/scheduled-reconciliation";
import { trialEmailService } from "./billing/trial-emails";
import { assistantRepository } from "./db/assistant";
import { billingRepository } from "./db/billing";
import { familyRepository } from "./db/families";
import { familyReceiptRepository } from "./db/family-receipts";
import { googlePlayRepository } from "./db/google-play";
import { compactMobileSyncChanges } from "./db/mobile-sync";
import { familyAlerts } from "./family-alerts";
import { refreshDailyFxRates } from "./fx/rates";
import { monthlyReportService } from "./monthly-report/service";
import { creditDueInterest } from "./interest/scheduled-credit";
import { handleQueuedJob } from "./job-handler";
import type { JobMessage } from "./jobs";
import { RateLimitDurableObject } from "./rate-limit-do";
import { deleteExpiredRateLimits } from "./rate-limit";
import { validateRequiredApiBindings } from "./readiness";
import { subscriptionRenewalService } from "./subscriptions/renewals";
import { sendIdleSubscriptionNudges } from "./subscriptions/usage-nudges";
import { bugReportService } from "./support/bug-reports";
import { dispatchBugfixDraft } from "./support/bugfix-dispatch";
import type { Bindings } from "./types";

export { RateLimitDurableObject };

const app = createApp();
const accountDeletionService = createAccountDeletionService();
const FIVE_MINUTE_CRON = "*/5 * * * *";
const DAILY_MAINTENANCE_CRON = "17 3 * * *";
const DAILY_INTEREST_CRON = "17 4 * * *";

/**
 * Runs one cron job and logs its failure instead of throwing, so a job that fails (for example a
 * query that hits a bad row) does not skip the jobs after it in the same tick. Jobs still run in
 * order, one at a time.
 */
async function runJob(job: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "Scheduled job failed",
        job,
        errorCode: error instanceof Error ? error.name : "unknown_error",
      }),
    );
  }
}

export default {
  fetch: app.fetch,
  async queue(batch, env) {
    validateRequiredApiBindings(env);
    for (const message of batch.messages) {
      try {
        await handleQueuedJob(env, message.body as JobMessage);
        message.ack();
      } catch (error) {
        console.error(
          JSON.stringify({
            message: "Queued job failed",
            type:
              message.body && typeof message.body === "object" && "type" in message.body
                ? message.body.type
                : undefined,
            errorCode: error instanceof Error ? error.name : "unknown_error",
          }),
        );
        message.retry();
      }
    }
  },
  async scheduled(controller, env) {
    validateRequiredApiBindings(env);
    if (controller.cron === FIVE_MINUTE_CRON) {
      // Every third tick: a draft takes longer than five minutes, and a slower cadence keeps two
      // runs from claiming the same report at once. First, so it runs even when work below fails.
      if (new Date(controller.scheduledTime).getUTCMinutes() % 15 === 0) {
        await runJob("bugfix-draft", async () => {
          const bugfix = await dispatchBugfixDraft(env);
          if (bugfix === "dispatched") {
            console.log(JSON.stringify({ message: "Bugfix draft workflow dispatched" }));
          }
        });
      }
      await runJob("billing-checkouts", async () => {
        const result = await reconcileDueBillingCheckouts(billingRepository, env, 25);
        if (result.checked > 0) {
          console.log(
            JSON.stringify({ message: "Pending billing checkouts reconciled", ...result }),
          );
        }
      });
      await runJob("google-play-recheck", async () => {
        const playRecheck = await recheckGooglePlaySubscriptions(googlePlayRepository, env, 25);
        if (playRecheck.checked > 0) {
          console.log(
            JSON.stringify({ message: "Google Play subscriptions rechecked", ...playRecheck }),
          );
        }
      });
      await runJob("bug-report-notifications", async () => {
        const notifications = await bugReportService.retryPendingNotifications(env, 25);
        if (notifications.claimed > 0) {
          console.log(
            JSON.stringify({ message: "Bug report notifications retried", ...notifications }),
          );
        }
      });
      await runJob("subscription-renewals", async () => {
        const renewals = await subscriptionRenewalService.runDueRenewals(env, 100);
        if (renewals.charged > 0 || renewals.uncovered > 0 || renewals.archived > 0) {
          console.log(JSON.stringify({ message: "Subscription renewals processed", ...renewals }));
        }
      });
      await runJob("subscription-renewal-notifications", async () => {
        const renewalNotifications = await subscriptionRenewalService.retryPendingNotifications(
          env,
          25,
        );
        if (renewalNotifications.claimed > 0) {
          console.log(
            JSON.stringify({
              message: "Subscription renewal notifications retried",
              ...renewalNotifications,
            }),
          );
        }
      });
      await runJob("trial-emails", async () => {
        const trialEmails = await trialEmailService.sendDue(env, 50);
        if (trialEmails.checked > 0) {
          console.log(JSON.stringify({ message: "Trial emails processed", ...trialEmails }));
        }
      });
      // Returns at once outside the first mornings of a Manila month; a small batch per tick keeps
      // a slow AI provider from holding up the next tick.
      await runJob("monthly-reports", async () => {
        const reports = await monthlyReportService.sendDue(
          env,
          10,
          new Date(controller.scheduledTime),
        );
        if (reports.checked > 0) {
          console.log(JSON.stringify({ message: "Monthly reports processed", ...reports }));
        }
      });
      await runJob("rate-limit-cleanup", async () => {
        const expiredCounters = await deleteExpiredRateLimits(env);
        if (expiredCounters > 0) {
          console.log(
            JSON.stringify({ message: "Expired rate limit counters deleted", expiredCounters }),
          );
        }
      });
      return;
    }
    if (controller.cron === DAILY_INTEREST_CRON) {
      await runJob("interest-credit", async () => {
        const result = await creditDueInterest(env);
        if (result.credited > 0) {
          console.log(JSON.stringify({ message: "Interest credited", ...result }));
        }
      });
      return;
    }
    if (controller.cron !== DAILY_MAINTENANCE_CRON) return;

    await runJob("fx-rates", async () => {
      const fx = await refreshDailyFxRates(env);
      if (fx) {
        console.log(
          JSON.stringify({
            message: "Daily exchange rates refreshed",
            date: fx.date,
            currencies: Object.keys(fx.unitsPerUsd).length,
          }),
        );
      }
    });
    await runJob("assistant-cleanup", async () => {
      for (;;) {
        const deleted = await assistantRepository.cleanupExpired(env);
        if (deleted > 0)
          console.log(JSON.stringify({ message: "Expired assistant chats deleted", deleted }));
        if (deleted < 100) break;
      }
    });
    await runJob("revoked-subscription-cancels", async () => {
      const result = await retryRevokedSubscriptionCancels(billingRepository, env, 25);
      if (result.checked > 0) {
        console.log(JSON.stringify({ message: "Revoked subscription cancels retried", ...result }));
      }
    });
    await runJob("account-deletions", async () => {
      const reconciled = await accountDeletionService.reconcile(env, 25);
      if (reconciled > 0)
        console.log(
          JSON.stringify({ message: "Pending account deletions reconciled", reconciled }),
        );
    });
    await runJob("closed-families", async () => {
      for (;;) {
        const deleted = await familyRepository.purgeClosed(env, 25);
        if (deleted > 0)
          console.log(JSON.stringify({ message: "Closed families deleted", deleted }));
        if (deleted < 25) break;
      }
    });
    await runJob("family-receipts", async () => {
      for (;;) {
        const deleted = await familyReceiptRepository.purgeExpired(env, 100);
        if (deleted > 0)
          console.log(JSON.stringify({ message: "Expired family receipts deleted", deleted }));
        if (deleted < 100) break;
      }
    });
    await runJob("bug-report-cleanup", async () => {
      for (;;) {
        const deleted = await bugReportService.cleanupExpired(env, 100);
        if (deleted > 0)
          console.log(JSON.stringify({ message: "Expired bug reports deleted", deleted }));
        if (deleted < 100) break;
      }
    });
    await runJob("family-digests", async () => {
      const digests = await familyAlerts.sendDailyDigests(env, new Date(controller.scheduledTime));
      if (digests > 0) console.log(JSON.stringify({ message: "Family digests sent", digests }));
    });
    await runJob("subscription-idle-nudges", async () => {
      const nudges = await sendIdleSubscriptionNudges(env, new Date(controller.scheduledTime));
      if (nudges.nudged > 0 || nudges.failed > 0) {
        console.log(JSON.stringify({ message: "Subscription idle nudges sent", ...nudges }));
      }
    });
    await runJob("mobile-sync-compaction", async () => {
      const syncCompaction = await compactMobileSyncChanges(env);
      if (syncCompaction.deletedChanges > 0 || syncCompaction.expiredClients > 0) {
        console.log(
          JSON.stringify({ message: "Mobile sync retention compacted", ...syncCompaction }),
        );
      }
    });
  },
} satisfies ExportedHandler<Bindings>;
