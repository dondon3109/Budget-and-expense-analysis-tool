import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { tenants, timestamps } from "./schema-tenants";

// Monthly spending report emails (0099_monthly_report_emails.sql). `enabled` is NULL until the
// owner chooses: Budget and Pro need 1 for the monthly email, and Free gets a yearly sample unless 0.
export const monthlyReportSettings = sqliteTable(
  "monthly_report_settings",
  {
    tenantId: text("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    enabled: integer("enabled", { mode: "boolean" }),
    unsubscribeToken: text("unsubscribe_token").notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("monthly_report_settings_token_unique").on(table.unsubscribeToken)],
);

export const monthlyReportDeliveries = sqliteTable(
  "monthly_report_deliveries",
  {
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** The reported month, `YYYY-MM`. */
    month: text("month").notNull(),
    kind: text("kind", { enum: ["monthly", "sample"] }).notNull(),
    status: text("status", { enum: ["claimed", "sent", "skipped", "failed"] }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    analysis: text("analysis", { enum: ["ai", "plain"] }),
    claimedAt: text("claimed_at").notNull(),
    finishedAt: text("finished_at"),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.month] }),
    index("monthly_report_deliveries_sample_idx").on(
      table.tenantId,
      table.kind,
      table.status,
      table.month,
    ),
    check("monthly_report_deliveries_kind_check", sql`${table.kind} IN ('monthly', 'sample')`),
    check(
      "monthly_report_deliveries_status_check",
      sql`${table.status} IN ('claimed', 'sent', 'skipped', 'failed')`,
    ),
  ],
);
