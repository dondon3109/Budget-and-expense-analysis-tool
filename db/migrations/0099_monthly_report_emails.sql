-- Monthly spending report emails. Budget and Pro workspaces get the report each month once the
-- owner turns it on (`enabled` 1). Free workspaces get one sample report a year unless the owner
-- turned emails off (`enabled` 0); NULL means the owner never chose. The token lets the link in
-- each email turn it off without signing in, so it is random and unique.
CREATE TABLE `monthly_report_settings` (
	`tenant_id` text PRIMARY KEY NOT NULL REFERENCES `tenants`(`id`) ON DELETE CASCADE,
	`enabled` integer CHECK (`enabled` IS NULL OR `enabled` IN (0, 1)),
	`unsubscribe_token` text NOT NULL,
	`created_at` text NOT NULL DEFAULT (datetime('now')),
	`updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `monthly_report_settings_token_unique` ON `monthly_report_settings` (`unsubscribe_token`);
--> statement-breakpoint
-- One row per workspace per reported month (`YYYY-MM`), claimed before the email is built so two
-- overlapping cron runs never send it twice. A failed send is retried a few times, then given up.
-- `kind` says whether it was the monthly report or a Free plan's yearly sample.
CREATE TABLE `monthly_report_deliveries` (
	`tenant_id` text NOT NULL REFERENCES `tenants`(`id`) ON DELETE CASCADE,
	`month` text NOT NULL,
	`kind` text NOT NULL CHECK (`kind` IN ('monthly', 'sample')),
	`status` text NOT NULL CHECK (`status` IN ('claimed', 'sent', 'skipped', 'failed')),
	`attempts` integer NOT NULL DEFAULT 0,
	`analysis` text CHECK (`analysis` IS NULL OR `analysis` IN ('ai', 'plain')),
	`claimed_at` text NOT NULL,
	`finished_at` text,
	PRIMARY KEY (`tenant_id`, `month`)
);
--> statement-breakpoint
CREATE INDEX `monthly_report_deliveries_sample_idx` ON `monthly_report_deliveries` (`tenant_id`, `kind`, `status`, `month`);
