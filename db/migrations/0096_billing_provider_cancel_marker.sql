-- A revocation also cancels the subscription at PayPal or Dodo. The webhook retries a failed
-- cancel only while the provider redelivers, so a daily pass retries the rest.
-- `provider_cancel_confirmed_at` records when that pass saw the provider subscription ended;
-- a revoked row without it is still owed a cancel check. The previously deployed Worker never
-- reads or writes the column.
ALTER TABLE `billing_subscriptions` ADD COLUMN `provider_cancel_confirmed_at` text;
--> statement-breakpoint
CREATE INDEX `billing_subscriptions_revoked_cancel_idx`
  ON `billing_subscriptions` (`revoked_at`)
  WHERE `revoked_at` IS NOT NULL AND `provider_cancel_confirmed_at` IS NULL;
