import { afterEach, describe, expect, it, vi } from "vitest";

import { accountRecipient } from "../src/account-email";
import type { Bindings } from "../src/types";
import { createD1TestDatabase } from "./helpers/d1-test-harness";

const databases: Array<{ close(): void }> = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

function environment() {
  const { binding, database } = createD1TestDatabase();
  databases.push(database);
  database.exec(`
    INSERT INTO tenants (id, kind, name) VALUES ('tenant-1', 'user', 'Workspace');
    INSERT INTO user_tenants (user_id, tenant_id) VALUES ('user-1', 'tenant-1');
  `);
  return {
    DB: binding,
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
  } as Bindings;
}

function supabaseUser(body: unknown, status = 200) {
  return vi.fn(
    async () => new Response(JSON.stringify(body), { status }),
  ) as unknown as typeof fetch;
}

describe("account email recipient", () => {
  it("reads the owner's sign-in address from Supabase", async () => {
    const env = environment();
    const fetcher = supabaseUser({ id: "user-1", email: "don@example.com", app_metadata: {} });

    await expect(accountRecipient(env, "tenant-1", fetcher)).resolves.toEqual({
      kind: "address",
      email: "don@example.com",
    });
    expect(fetcher).toHaveBeenCalledWith(
      "https://project.supabase.co/auth/v1/admin/users/user-1",
      expect.anything(),
    );
  });

  it("sends nothing to an account flagged as a test account", async () => {
    const env = environment();
    const flagged = { email: "e2e@example.com", app_metadata: { test_account: true } };

    await expect(accountRecipient(env, "tenant-1", supabaseUser(flagged))).resolves.toEqual({
      kind: "test_account",
    });
    // Older Supabase API versions nest the record in `user`.
    await expect(
      accountRecipient(env, "tenant-1", supabaseUser({ user: flagged })),
    ).resolves.toEqual({ kind: "test_account" });
  });

  it.each([
    ["no app_metadata", undefined],
    ["the flag off", { test_account: false }],
    ["a string flag", { test_account: "true" }],
    ["a flag only in user_metadata", { provider: "email" }],
    ["malformed app_metadata", "test_account"],
  ])("treats an account with %s as real", async (_label, appMetadata) => {
    const env = environment();
    const fetcher = supabaseUser({
      email: "don@example.com",
      app_metadata: appMetadata,
      user_metadata: { test_account: true },
    });

    await expect(accountRecipient(env, "tenant-1", fetcher)).resolves.toEqual({
      kind: "address",
      email: "don@example.com",
    });
  });

  it("answers null when the address cannot be read", async () => {
    const env = environment();

    await expect(
      accountRecipient(env, "tenant-1", supabaseUser({ message: "not found" }, 404)),
    ).resolves.toBeNull();
    await expect(
      accountRecipient(env, "no-owner", supabaseUser({ email: "don@example.com" })),
    ).resolves.toBeNull();
  });
});
