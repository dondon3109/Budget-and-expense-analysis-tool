import { EFFECTIVE_TIER_RANK_SQL } from "../billing/entitlements";
import type { ReportPeriod } from "../monthly-report/period";
import type { Bindings } from "../types";

/** Attempts per workspace per month, counting a run that died mid-send, before it is given up. */
export const MONTHLY_REPORT_MAX_ATTEMPTS = 3;
/** A claim this old is from a run that never finished, so another run may take it over. */
const STALE_CLAIM_MS = 30 * 60 * 1_000;

/** `monthly` for Budget and Pro, `sample` for a Free workspace's one report a year. */
export type MonthlyReportKind = "monthly" | "sample";

export interface DueMonthlyReport {
  tenantId: string;
  kind: MonthlyReportKind;
}

export type MonthlyReportOutcome =
  { status: "sent"; analysis: "ai" | "plain" } | { status: "skipped" } | { status: "failed" };

/** `YYYY-MM` twelve months before `month`. */
export function monthTwelveMonthsBefore(month: string): string {
  const [year, monthNumber] = month.split("-");
  return `${String(Number(year) - 1).padStart(4, "0")}-${monthNumber}`;
}

function newUnsubscribeToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

/**
 * The monthly report opt-in and its deliveries. Settings methods take the tenant from the auth
 * context; `unsubscribe` takes only the token from an email, and `due`, `unsubscribeToken`,
 * `claim`, and `finish` are system-scoped for the cron.
 */
export interface MonthlyReportRepository {
  /** True only once the owner turned the monthly email on. */
  enabled(env: Bindings, tenantId: string): Promise<boolean>;
  setEnabled(env: Bindings, tenantId: string, enabled: boolean): Promise<boolean>;
  /** Turns the email off for whoever holds the token; unknown tokens change nothing. */
  unsubscribe(env: Bindings, token: string): Promise<void>;
  due(env: Bindings, period: ReportPeriod, now: Date, limit: number): Promise<DueMonthlyReport[]>;
  /** The workspace's token, made now (without choosing for the owner) if it has none yet. */
  unsubscribeToken(env: Bindings, tenantId: string): Promise<string>;
  claim(
    env: Bindings,
    tenantId: string,
    month: string,
    kind: MonthlyReportKind,
    now: Date,
  ): Promise<boolean>;
  finish(
    env: Bindings,
    tenantId: string,
    month: string,
    outcome: MonthlyReportOutcome,
    now: Date,
  ): Promise<void>;
}

export function createMonthlyReportRepository(): MonthlyReportRepository {
  async function readEnabled(env: Bindings, tenantId: string): Promise<boolean> {
    const row = await env.DB.prepare(
      "SELECT enabled FROM monthly_report_settings WHERE tenant_id = ?",
    )
      .bind(tenantId)
      .first<{ enabled: number | null }>();
    return row?.enabled === 1;
  }

  return {
    enabled: readEnabled,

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
      return readEnabled(env, tenantId);
    },

    async unsubscribe(env, token) {
      await env.DB.prepare(
        `UPDATE monthly_report_settings SET enabled = 0, updated_at = datetime('now')
         WHERE unsubscribe_token = ? AND (enabled IS NULL OR enabled = 1)`,
      )
        .bind(token)
        .run();
    },

    async due(env, period, now, limit) {
      // Personal workspaces only: a family has no single owner to email. A month with no income or
      // spending gets no report, and is checked without writing a delivery row.
      // Budget and Pro (rank above 0) get the monthly email once turned on. Free gets a sample
      // unless the owner turned emails off and no sample went out in the last twelve months.
      const { results } = await env.DB.prepare(
        `SELECT tenantId, kind FROM (
           SELECT t.id AS tenantId,
                  CASE WHEN ${EFFECTIVE_TIER_RANK_SQL.replace("?", "t.id")} > 0
                       THEN 'monthly' ELSE 'sample' END AS kind,
                  s.enabled AS enabled
           FROM tenants t
           LEFT JOIN monthly_report_settings s ON s.tenant_id = t.id
           LEFT JOIN monthly_report_deliveries d ON d.tenant_id = t.id AND d.month = ?1
           WHERE t.kind = 'user'
             AND (s.enabled IS NULL OR s.enabled = 1)
             AND (d.tenant_id IS NULL
                  OR (d.attempts < ?2 AND (d.status = 'failed'
                      OR (d.status = 'claimed' AND d.claimed_at < ?3))))
             AND EXISTS (
               SELECT 1 FROM transactions x
               WHERE x.tenant_id = t.id AND x.kind IN ('income', 'expense')
                 AND x.deleted_at IS NULL AND x.date >= ?4 AND x.date <= ?5
             )
         )
         WHERE (kind = 'monthly' AND enabled = 1)
            OR (kind = 'sample' AND NOT EXISTS (
                  SELECT 1 FROM monthly_report_deliveries p
                  WHERE p.tenant_id = tenantId AND p.kind = 'sample' AND p.status = 'sent'
                    AND p.month > ?6
                ))
         ORDER BY tenantId
         LIMIT ?7`,
      )
        .bind(
          period.month,
          MONTHLY_REPORT_MAX_ATTEMPTS,
          new Date(now.getTime() - STALE_CLAIM_MS).toISOString(),
          period.from,
          period.to,
          monthTwelveMonthsBefore(period.month),
          limit,
        )
        .all<DueMonthlyReport>();
      return results;
    },

    async unsubscribeToken(env, tenantId) {
      await env.DB.prepare(
        `INSERT INTO monthly_report_settings (tenant_id, enabled, unsubscribe_token)
         VALUES (?1, NULL, ?2)
         ON CONFLICT(tenant_id) DO NOTHING`,
      )
        .bind(tenantId, newUnsubscribeToken())
        .run();
      const row = await env.DB.prepare(
        "SELECT unsubscribe_token AS token FROM monthly_report_settings WHERE tenant_id = ?",
      )
        .bind(tenantId)
        .first<{ token: string }>();
      if (!row) throw new Error("monthly_report_token_unavailable");
      return row.token;
    },

    async claim(env, tenantId, month, kind, now) {
      // The conflict branch's WHERE makes the claim atomic when two cron runs overlap.
      const result = await env.DB.prepare(
        `INSERT INTO monthly_report_deliveries
           (tenant_id, month, kind, status, attempts, claimed_at)
         VALUES (?1, ?2, ?6, 'claimed', 1, ?3)
         ON CONFLICT(tenant_id, month) DO UPDATE SET
           kind = excluded.kind,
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
          kind,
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
