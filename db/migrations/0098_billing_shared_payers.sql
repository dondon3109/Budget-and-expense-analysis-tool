-- Two Zoption accounts may pay with the same PayPal payer or Dodo customer, as 0021 decided.
-- 0064 rebuilt `billing_customers` and recreated the unique (provider, provider_customer_id)
-- index from 0020's index list, so a payer already linked to one tenant failed the link
-- upsert for a second tenant and the webhook answered 500. No code resolves a tenant from a
-- payer: the tenant comes from the checkout reference or the stored subscription row, so the
-- index is not recreated as a plain one. Dropping it only relaxes a constraint, so the
-- previously deployed Worker keeps working.
DROP INDEX IF EXISTS `billing_customers_provider_customer_unique`;
