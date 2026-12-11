import type { MonthlyReportSettings } from "@zoption/shared";

import type { Bindings } from "../types";

/** Attempts per workspace per month, counting a run that died mid-send, before it is given up. */
export const MONTHLY_REPORT_MAX_ATTEMPTS = 3;
/** A claim this old is from a run that never finished, so another run may take it over. */
const STALE_CLAIM_MS = 30 * 60 * 1_000;

export interface DueMonthlyReport {
  tenantId: string;
  unsubscribeToken: string;
}

export type MonthlyReportOutcome =
  { status: "sent"; analysis: "ai" | "plain" } | { status: "skipped" } | { status: "failed" };

function newUnsubscribeToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

/**
 * The monthly report opt-in and its deliveries. Settings methods take the tenant from the auth
 * context; `unsubscribe` takes only the token from an email, and `due`, `claim`, and `finish` are
 * system-scoped for the cron.
 */
export interface MonthlyReportRepository {
  settings(env: Bindings, tenantId: string): Promise<MonthlyReportSettings>;
  setEnabled(env: Bindings, tenantId: string, enabled: boolean): Promise<MonthlyReportSettings>;
  /** Turns the email off for whoever holds the token; unknown tokens change nothing. */
  unsubscribe(env: Bindings, token: string): Promise<void>;
  due(env: Bindings, month: string, now: Date, limit: number): Promise<DueMonthlyReport[]>;
  claim(env: Bindings, tenantId: string, month: string, now: Date): Promise<boolean>;
  finish(
    env: Bindings,
    tenantId: string,
    month: string,
    outcome: MonthlyReportOutcome,
    now: Date,
  ): Promise<void>;
}

export function createMonthlyReportRepository(): MonthlyReportRepository {
  async function settings(env: Bindings, tenantId: string): Promise<MonthlyReportSettings> {
    const row = await env.DB.prepare(
      "SELECT enabled FROM monthly_report_settings WHERE tenant_id = ?",
    )
      .bind(tenantId)
      .first<{ enabled: number }>();
    return { enabled: row?.enabled === 1 };
  }

  return {
    settings,

    async setEnabled(env, tenantId, enabled) {
      // The token is made once and kept, so links in earlier emails keep working.
      await env.DB.prepare(
        `INSERT INTO monthly_report_settings (tenant_id, enabled, unsubscribe_token)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(tenant_id) DO UPDATE SET
           enabled = excluded.enabled,
           updated_at = datetime('now')`,
      )
        .bind(tenantId, enabled ? 1 : 0, newUnsubscribeToken())
        .run();
      return settings(env, tenantId);
    },

    async unsubscribe(env, token) {
      await env.DB.prepare(
        `UPDATE monthly_report_settings SET enabled = 0, updated_at = datetime('now')
         WHERE unsubscribe_token = ? AND enabled = 1`,
      )
        .bind(token)
        .run();
    },

    async due(env, month, now, limit) {
      // Personal workspaces only: a family has no single owner to email.
      const { results } = await env.DB.prepare(
        `SELECT s.tenant_id AS tenantId, s.unsubscribe_token AS unsubscribeToken
         FROM monthly_report_settings s
         JOIN tenants t ON t.id = s.tenant_id AND t.kind = 'user'
         LEFT JOIN monthly_report_deliveries d ON d.tenant_id = s.tenant_id AND d.month = ?1
         WHERE s.enabled = 1
           AND (d.tenant_id IS NULL
                OR (d.attempts < ?2 AND (d.status = 'failed'
                    OR (d.status = 'claimed' AND d.claimed_at < ?3))))
         ORDER BY s.tenant_id
         LIMIT ?4`,
      )
        .bind(
          month,
          MONTHLY_REPORT_MAX_ATTEMPTS,
          new Date(now.getTime() - STALE_CLAIM_MS).toISOString(),
          limit,
        )
        .all<DueMonthlyReport>();
      return results;
    },

    async claim(env, tenantId, month, now) {
      // The conflict branch's WHERE makes the claim atomic when two cron runs overlap.
      const result = await env.DB.prepare(
        `INSERT INTO monthly_report_deliveries (tenant_id, month, status, attempts, claimed_at)
         VALUES (?1, ?2, 'claimed', 1, ?3)
         ON CONFLICT(tenant_id, month) DO UPDATE SET
           status = 'claimed',
           attempts = monthly_report_deliveries.attempts + 1,
           claimed_at = excluded.claimed_at,
           finished_at = NULL
         WHERE monthly_report_deliveries.attempts < ?4
           AND (monthly_report_deliveries.status = 'failed'
                OR (monthly_report_deliveries.status = 'claimed'
                    AND monthly_report_deliveries.claimed_at < ?5))`,
      )
        .bind(
          tenantId,
          month,
          now.toISOString(),
          MONTHLY_REPORT_MAX_ATTEMPTS,
          new Date(now.getTime() - STALE_CLAIM_MS).toISOString(),
        )
        .run();
      return (result.meta.changes ?? 0) > 0;
    },

    async finish(env, tenantId, month, outcome, now) {
      await env.DB.prepare(
        `UPDATE monthly_report_deliveries SET status = ?1, analysis = ?2, finished_at = ?3
         WHERE tenant_id = ?4 AND month = ?5`,
      )
        .bind(
          outcome.status,
          outcome.status === "sent" ? outcome.analysis : null,
          now.toISOString(),
          tenantId,
          month,
        )
        .run();
    },
  };
}

export const monthlyReportRepository = createMonthlyReportRepository();
