import { supabaseAdminUserResponseSchema } from "@zoption/shared";

import type { Bindings } from "./types";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/**
 * Where an account email for a workspace goes: the owner's sign-in address, nowhere for a test
 * account, or null when the address cannot be read.
 */
export type AccountRecipient = { kind: "address"; email: string } | { kind: "test_account" } | null;

/**
 * The address the account signs in with. Supabase owns it, so it is read at delivery time
 * instead of being mirrored into D1 where it would go stale after an address change.
 *
 * Every email the Worker sends to a workspace on its own schedule (missed bill reminders, Pro
 * trial emails, monthly reports) resolves its recipient here, so this is the one place a test
 * account is kept out of them. A test account carries `app_metadata.test_account: true` in
 * Supabase; the release e2e accounts sit on an address that cannot receive mail, and sending
 * there only bounces.
 */
export async function accountRecipient(
  env: Bindings,
  tenantId: string,
  fetcher: typeof fetch = fetch,
): Promise<AccountRecipient> {
  const baseUrl = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceRoleKey) return null;

  const owner = await env.DB.prepare(
    "SELECT user_id AS userId FROM user_tenants WHERE tenant_id = ? LIMIT 1",
  )
    .bind(tenantId)
    .first<{ userId: string }>();
  if (!owner?.userId) return null;

  const response = await fetcher(
    `${baseUrl}/auth/v1/admin/users/${encodeURIComponent(owner.userId)}`,
    { headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` } },
  );
  if (!response.ok) return null;

  const parsed = supabaseAdminUserResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return null;
  const user = "user" in parsed.data ? parsed.data.user : parsed.data;
  if (user.app_metadata?.test_account === true) return { kind: "test_account" };
  return { kind: "address", email: user.email };
}
