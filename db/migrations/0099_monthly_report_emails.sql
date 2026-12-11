-- Monthly spending report emails. A workspace gets a row once its owner turns the email on, and
-- no row means off, so nobody is emailed without choosing it. The token lets the link in each
-- email turn it off without signing in, so it is random and unique.
CREATE TABLE `monthly_report_settings` (
	`tenant_id` text PRIMARY KEY NOT NULL REFERENCES `tenants`(`id`) ON DELETE CASCADE,
	`enabled` integer NOT NULL DEFAULT 0 CHECK (`enabled` IN (0, 1)),
	`unsubscribe_token` text NOT NULL,
	`created_at` text NOT NULL DEFAULT (datetime('now')),
	`updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `monthly_report_settings_token_unique` ON `monthly_report_settings` (`unsubscribe_token`);
--> statement-breakpoint
CREATE INDEX `monthly_report_settings_enabled_idx` ON `monthly_report_settings` (`enabled`);
--> statement-breakpoint
-- One row per workspace per reported month (`YYYY-MM`), claimed before the email is built so two
-- overlapping cron runs never send it twice. A failed send is retried a few times, then given up.
CREATE TABLE `monthly_report_deliveries` (
	`tenant_id` text NOT NULL REFERENCES `tenants`(`id`) ON DELETE CASCADE,
	`month` text NOT NULL,
	`status` text NOT NULL CHECK (`status` IN ('claimed', 'sent', 'skipped', 'failed')),
	`attempts` integer NOT NULL DEFAULT 0,
	`analysis` text CHECK (`analysis` IS NULL OR `analysis` IN ('ai', 'plain')),
	`claimed_at` text NOT NULL,
	`finished_at` text,
	PRIMARY KEY (`tenant_id`, `month`)
);
