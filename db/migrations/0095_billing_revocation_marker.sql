-- A refund, reversal, or dispute ends a subscription for good. `revoked_at` records when the
-- first one arrived; `applySubscriptionUpdate` never writes a later provider update over a row
-- that has it, because Dodo and PayPal may keep reporting the subscription as active after the
-- money was taken back. A new purchase gets a new provider subscription id, so a new row.
ALTER TABLE `billing_subscriptions` ADD COLUMN `revoked_at` text;
--> statement-breakpoint
-- The paid views also refuse a revoked row, so no other write path can make one entitle again.
-- Both are recreated unchanged apart from that condition; the deployed Worker reads the same
-- columns. `effective_pro_*` stay as they are for the previously deployed Worker.
DROP VIEW IF EXISTS `effective_plan_access`;
--> statement-breakpoint
DROP VIEW IF EXISTS `paid_plan_subscriptions`;
--> statement-breakpoint
CREATE VIEW `paid_plan_subscriptions` AS
SELECT `tenant_id`, `provider`, `family_tenant_id`,
       MAX(
         CASE WHEN `plan` IN ('budget', 'family_budget') THEN 1 ELSE 2 END,
         CASE
           WHEN `entitled_until` IS NOT NULL AND datetime(`entitled_until`) > datetime('now')
           THEN CASE `entitled_plan`
             WHEN 'budget' THEN 1 WHEN 'family_budget' THEN 1
             WHEN 'pro' THEN 2 WHEN 'family_pro' THEN 2
             ELSE 0
           END
           ELSE 0
         END
       ) AS `rank`
FROM `billing_subscriptions`
WHERE `revoked_at` IS NULL
  AND `current_period_ends_at` IS NOT NULL
  AND datetime(`current_period_ends_at`) > datetime('now')
  AND (
    `status` IN ('active', 'trialing')
    OR (`status` = 'canceled' AND `cancel_at_period_end` = 1)
  );
--> statement-breakpoint
CREATE VIEW `effective_plan_access` AS
SELECT COALESCE(`family_tenant_id`, `tenant_id`) AS `tenant_id`,
       CASE WHEN `family_tenant_id` IS NULL THEN `provider` ELSE 'family' END AS `source`,
       `rank`, `family_tenant_id`
FROM `paid_plan_subscriptions`
UNION ALL
SELECT ut.`tenant_id`, 'family' AS `source`, paid.`rank`, paid.`family_tenant_id`
FROM `paid_plan_subscriptions` AS paid
JOIN `tenant_members` AS member ON member.`tenant_id` = paid.`family_tenant_id`
JOIN `user_tenants` AS ut ON ut.`user_id` = member.`user_id`
UNION ALL
SELECT ut.`tenant_id`, 'platform_admin' AS `source`, 2 AS `rank`, NULL AS `family_tenant_id`
FROM `user_tenants` AS ut
JOIN `platform_admin_grants` AS grant ON grant.`user_id` = ut.`user_id`
WHERE grant.`complimentary_pro_enabled` = 1
UNION ALL
SELECT ut.`tenant_id`, 'sponsored' AS `source`, 2 AS `rank`, NULL AS `family_tenant_id`
FROM `user_tenants` AS ut
JOIN `sponsored_pro_seats` AS seat ON seat.`beneficiary_user_id` = ut.`user_id`
JOIN `platform_admin_grants` AS grant ON grant.`user_id` = seat.`sponsor_user_id`
WHERE seat.`state` = 'active'
  AND grant.`complimentary_pro_enabled` = 1
UNION ALL
SELECT `tenant_id`, 'trial' AS `source`, 2 AS `rank`, NULL AS `family_tenant_id`
FROM `pro_trials`
WHERE datetime(`ends_at`) > datetime('now');
