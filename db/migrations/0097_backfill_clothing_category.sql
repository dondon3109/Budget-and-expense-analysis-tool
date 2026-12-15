-- Clothing joined the starter categories after most personal workspaces were created, and starter
-- rows are only written when a tenant is created. This gives every existing personal workspace
-- the same `tenant:category:clothing` row a new one gets (the id shape of `starterStatements`).
--
-- A workspace that already has a live category named Clothing is left alone so it does not end up
-- with two. The categories insert trigger records the mobile sync change, so phones pull the new
-- category on their next sync.
INSERT OR IGNORE INTO `categories` (`id`, `tenant_id`, `name`, `kind`, `color`, `icon_emoji`, `origin`, `required_plan`, `archived`)
SELECT `tenants`.`id` || ':category:clothing', `tenants`.`id`, 'Clothing', 'expense', '#a855f7', '👕', 'starter', 'free', 0
FROM `tenants`
WHERE `tenants`.`kind` = 'user'
  AND NOT EXISTS (
    SELECT 1 FROM `categories`
    WHERE `categories`.`tenant_id` = `tenants`.`id`
      AND `categories`.`kind` = 'expense'
      AND lower(trim(`categories`.`name`)) = 'clothing'
  );
