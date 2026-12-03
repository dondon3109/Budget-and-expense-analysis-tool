/// <reference types="node" />

import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import { cashflowWindowStart } from "@zoption/shared";

import { migrations } from "./migrations";
import { LocalWorkspaceRepository } from "./repository";

describe("encrypted local workspace repository", () => {
  it("decodes aggregate database state into typed application values", async () => {
    const database = {
      getFirstAsync: jest.fn(() =>
        Promise.resolve({
          account_count: 2,
          category_count: 4,
          transaction_count: 8,
          unsynced_operation_count: 1,
          unresolved_conflict_count: 0,
        }),
      ),
    };

    const repository = new LocalWorkspaceRepository(database as never);
    await expect(repository.getStats()).resolves.toEqual({
      accountCount: 2,
      categoryCount: 4,
      transactionCount: 8,
      unsyncedOperationCount: 1,
      unresolvedConflictCount: 0,
    });
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      expect.stringContaining("FROM sync_outbox"),
    );
  });

  it("rejects malformed native database values", async () => {
    const database = {
      getFirstAsync: jest.fn(() =>
        Promise.resolve({
          account_count: -1,
          category_count: 0,
          transaction_count: 0,
          unsynced_operation_count: 0,
          unresolved_conflict_count: 0,
        }),
      ),
    };

    await expect(new LocalWorkspaceRepository(database as never).getStats()).rejects.toThrow();
  });

  it("maps synchronized rows to the shared transaction presentation contract", async () => {
    const database = {
      getAllAsync: jest.fn(() =>
        Promise.resolve([
          {
            id: "transaction-1",
            date: "2026-08-13",
            description: "Lunch",
            amount_minor: -25_000,
            currency: "PHP",
            kind: "expense",
            category_id: "category-1",
            category_name: "Dining",
            category_color: "#123456",
            account_id: "account-1",
            account_name: "Wallet",
            notes: null,
            transfer_group_id: null,
            transfer_fee_minor: null,
            to_account_id: null,
            to_account_name: null,
            sync_state: "synced",
            author_user_id: "user-2",
          },
        ]),
      ),
    };

    await expect(
      new LocalWorkspaceRepository(database as never).listTransactions(),
    ).resolves.toMatchObject([
      {
        transaction: {
          id: "transaction-1",
          description: "Lunch",
          amountMinor: -25_000,
          accountName: "Wallet",
        },
        syncState: "synced",
        authorUserId: "user-2",
      },
    ]);
  });

  it("builds parameterized search and filter queries", async () => {
    const getAllAsync = jest.fn().mockResolvedValue([]);
    const repository = new LocalWorkspaceRepository({ getAllAsync } as never);

    await repository.queryTransactions({
      search: "coffee",
      kind: "expense",
      accountId: "account-1",
      limit: 25,
    });

    const [sql, ...params] = getAllAsync.mock.calls[0] as [string, ...Array<string | number>];
    expect(sql).toContain("transaction_row.kind = ?");
    expect(sql).toContain("transaction_row.account_id = ?");
    expect(sql).toContain("instr(lower(transaction_row.description), lower(?))");
    expect(sql).toContain("instr(lower(category.name), lower(?))");
    expect(params).toEqual(["expense", "account-1", "coffee", "coffee", 25]);

    await repository.queryTransactions({});
    const [plainSql, ...plainParams] = getAllAsync.mock.calls[1] as [
      string,
      ...Array<string | number>,
    ];
    expect(plainSql).not.toContain("instr(lower");
    expect(plainSql).not.toContain("transaction_row.kind = ?");
    expect(plainParams).toEqual([100]);

    await repository.queryTransactions({ month: "2026-08-01", limit: 200 });
    const [monthSql, ...monthParams] = getAllAsync.mock.calls[2] as [
      string,
      ...Array<string | number>,
    ];
    expect(monthSql).toContain("transaction_row.date >= ?");
    expect(monthSql).toContain("transaction_row.date < date(?, '+1 month')");
    expect(monthParams).toEqual(["2026-08-01", "2026-08-01", 200]);

    await repository.queryTransactions({ month: "2026-08-01" });
    const [fullMonthSql, ...fullMonthParams] = getAllAsync.mock.calls[3] as [
      string,
      ...Array<string | number>,
    ];
    expect(fullMonthSql).not.toContain("LIMIT");
    expect(fullMonthParams).toEqual(["2026-08-01", "2026-08-01"]);

    await repository.queryTransactions({ limit: null });
    const [allSql, ...allParams] = getAllAsync.mock.calls[4] as [string, ...Array<string | number>];
    expect(allSql).not.toContain("LIMIT");
    expect(allSql).not.toContain("transaction_row.date >= ?");
    expect(allParams).toEqual([]);

    await expect(repository.queryTransactions({ month: "2026-08-02" })).rejects.toThrow(
      "Use the first day of the month.",
    );
  });

  it("orders same-date transactions by local insert order so the newest entry is first", async () => {
    const getAllAsync = jest.fn().mockResolvedValue([]);
    const repository = new LocalWorkspaceRepository({ getAllAsync } as never);

    await repository.queryTransactions({});
    const [listSql] = getAllAsync.mock.calls[0] as [string, ...Array<string | number>];
    expect(listSql).toContain("ORDER BY transaction_row.date DESC, transaction_row.rowid DESC");

    await repository.getDashboardData("2026-08-14");
    // Call 0 is the transaction list above; the dashboard window read is next.
    const [dashboardSql] = getAllAsync.mock.calls[1] as [string, ...Array<string | number>];
    expect(dashboardSql).toContain("ORDER BY t.date DESC, t.rowid DESC");
  });

  it("bounds the dashboard ledger read to the chart window and reads recent activity on its own", async () => {
    const getAllAsync = jest.fn().mockResolvedValue([]);
    const repository = new LocalWorkspaceRepository({ getAllAsync } as never);

    await repository.getDashboardData("2026-08-14");

    const [windowSql, windowStart] = getAllAsync.mock.calls[0] as [string, string];
    expect(windowSql).toContain("AND t.date >= ?");
    expect(windowStart).toBe(cashflowWindowStart("2026-08-14"));

    // The newest rows from any date tell Home the ledger is not empty, so it
    // is the one dashboard read that is not bounded by the window.
    const [recentSql] = getAllAsync.mock.calls[1] as [string];
    expect(recentSql).not.toContain("t.date >=");
    expect(recentSql).toContain("LIMIT 3");
  });

  it("decodes native account and category setup rows without financial state in memory stores", async () => {
    const database = {
      getAllAsync: jest
        .fn()
        .mockResolvedValueOnce([
          {
            id: "account-1",
            name: "Wallet",
            type: "cash",
            currency: "PHP",
            system: 0,
            server_revision: 2,
            sync_state: "synced",
          },
        ])
        .mockResolvedValueOnce([
          {
            id: "category-1",
            name: "Dining",
            kind: "expense",
            color: "#123456",
            system: 0,
            required_plan: "free",
            locked: 0,
            server_revision: 3,
            sync_state: "pending",
          },
        ]),
    };

    await expect(
      new LocalWorkspaceRepository(database as never).getReferenceData(),
    ).resolves.toEqual({
      accounts: [
        {
          id: "account-1",
          name: "Wallet",
          type: "cash",
          currency: "PHP",
          system: false,
          serverRevision: 2,
          syncState: "synced",
        },
      ],
      categories: [
        {
          id: "category-1",
          name: "Dining",
          kind: "expense",
          color: "#123456",
          iconEmoji: "🍔",
          system: false,
          requiredPlan: "free",
          locked: false,
          serverRevision: 3,
          syncState: "pending",
        },
      ],
    });
  });

  it("returns only decoded local choices and an editable non-transfer transaction", async () => {
    const database = {
      getAllAsync: jest
        .fn()
        .mockResolvedValueOnce([
          { id: "account-1", name: "Wallet", type: "cash", currency: "PHP", pending: 0 },
        ])
        .mockResolvedValueOnce([
          {
            id: "category-1",
            name: "Dining",
            kind: "expense",
            color: "#123456",
            pending: 0,
          },
        ]),
      getFirstAsync: jest.fn(() =>
        Promise.resolve({
          id: "transaction-1",
          account_id: "account-1",
          category_id: "category-1",
          date: "2026-08-13",
          description: "Lunch",
          amount_minor: -25_000,
          currency: "PHP",
          kind: "expense",
          notes: "Team meal",
          transfer_group_id: null,
          transfer_fee_minor: null,
          debt_id: null,
          deleted_at: null,
          sync_state: "pending",
          author_user_id: null,
        }),
      ),
    };

    await expect(
      new LocalWorkspaceRepository(database as never).getTransactionFormData("transaction-1"),
    ).resolves.toEqual({
      accounts: [
        { id: "account-1", name: "Wallet", type: "cash", currency: "PHP", pending: false },
      ],
      categories: [
        {
          id: "category-1",
          name: "Dining",
          kind: "expense",
          color: "#123456",
          iconEmoji: "🍔",
          pending: false,
        },
      ],
      transaction: {
        id: "transaction-1",
        input: {
          accountId: "account-1",
          categoryId: "category-1",
          date: "2026-08-13",
          description: "Lunch",
          amountMinor: 25_000,
          currency: "PHP",
          kind: "expense",
          notes: "Team meal",
          debtId: null,
        },
        syncState: "pending",
        authorUserId: null,
      },
      unavailableReason: null,
    });
    expect(database.getAllAsync).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("server_revision > 0"),
    );
    expect(database.getAllAsync).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("server_revision > 0"),
    );
  });

  it("returns a linked transfer as one editable atomic command", async () => {
    const database = {
      getAllAsync: jest
        .fn()
        .mockResolvedValueOnce([
          { id: "account-1", name: "Wallet", type: "cash", currency: "PHP", pending: 0 },
          { id: "account-2", name: "Savings", type: "savings", currency: "PHP", pending: 0 },
        ])
        .mockResolvedValueOnce([
          {
            id: "category-transfer",
            name: "Transfer",
            kind: "transfer",
            color: "#008877",
            pending: 0,
          },
        ])
        .mockResolvedValueOnce([
          {
            id: "transaction-1",
            account_id: "account-1",
            category_id: "category-transfer",
            date: "2026-08-13",
            description: "Transfer",
            amount_minor: -25_000,
            currency: "PHP",
            kind: "transfer",
            notes: null,
            transfer_group_id: "group-1",
            transfer_fee_minor: 100,
            debt_id: null,
            deleted_at: null,
            sync_state: "synced",
            author_user_id: null,
          },
          {
            id: "transaction-2",
            account_id: "account-2",
            category_id: "category-transfer",
            date: "2026-08-13",
            description: "Transfer",
            amount_minor: 24_900,
            currency: "PHP",
            kind: "transfer",
            notes: null,
            transfer_group_id: "group-1",
            transfer_fee_minor: null,
            debt_id: null,
            deleted_at: null,
            sync_state: "synced",
            author_user_id: null,
          },
        ]),
      getFirstAsync: jest.fn(() =>
        Promise.resolve({
          id: "transaction-1",
          account_id: "account-1",
          category_id: "category-transfer",
          date: "2026-08-13",
          description: "Transfer",
          amount_minor: -25_000,
          currency: "PHP",
          kind: "transfer",
          notes: null,
          transfer_group_id: "group-1",
          transfer_fee_minor: 100,
          debt_id: null,
          deleted_at: null,
          sync_state: "synced",
          author_user_id: null,
        }),
      ),
    };

    const result = await new LocalWorkspaceRepository(database as never).getTransactionFormData(
      "transaction-1",
    );
    expect(result).toMatchObject({
      transaction: {
        id: "transaction-1",
        input: {
          kind: "transfer",
          fromAccountId: "account-1",
          toAccountId: "account-2",
          categoryId: "category-transfer",
          amountMinor: 25_000,
          transferFeeMinor: 100,
        },
        syncState: "synced",
      },
      unavailableReason: null,
    });
  });

  it("builds dashboard rows with ledger balances and interest", async () => {
    const database = {
      getAllAsync: jest
        .fn()
        .mockResolvedValueOnce([
          {
            id: "transaction-1",
            date: "2026-08-10",
            description: "Lunch",
            amount_minor: -25_000,
            currency: "PHP",
            kind: "expense",
            category_id: "category-1",
            category_name: "Dining",
            category_color: "#123456",
            account_name: "Wallet",
          },
        ])
        .mockResolvedValueOnce([
          {
            id: "transaction-1",
            date: "2026-08-10",
            description: "Lunch",
            amount_minor: -25_000,
            currency: "PHP",
            kind: "expense",
            category_id: "category-1",
            category_name: "Dining",
            category_color: "#123456",
            account_name: "Wallet",
          },
        ])
        .mockResolvedValueOnce([
          {
            id: "account-1",
            name: "Wallet",
            type: "cash",
            currency: "PHP",
            archived: 0,
            system: 0,
            interest_json: JSON.stringify({
              enabled: true,
              annualRateBasisPoints: 500,
              frequency: "monthly",
              payDay: 15,
            }),
          },
        ])
        .mockResolvedValueOnce([
          { account_id: "account-1", currency: "PHP", balance_minor: 12_000 },
          { account_id: "account-1", currency: "JPY", balance_minor: 150_000 },
        ])
        .mockResolvedValueOnce([
          {
            category_id: "category-1",
            category_name: "Dining",
            category_color: "#123456",
            month: "2026-08-01",
            limit_minor: 50_000,
          },
        ]),
    };

    const result = await new LocalWorkspaceRepository(database as never).getDashboardData(
      "2026-08-14",
    );
    expect(result.recentTransactions).toHaveLength(1);
    expect(result.transactions).toEqual([
      {
        id: "transaction-1",
        date: "2026-08-10",
        description: "Lunch",
        amountMinor: -25_000,
        currency: "PHP",
        kind: "expense",
        categoryId: "category-1",
        categoryName: "Dining",
        categorySystemKey: null,
        categoryColor: "#123456",
        categoryIconEmoji: "🍔",
        accountName: "Wallet",
      },
    ]);
    expect(result.accounts).toEqual([
      {
        id: "account-1",
        name: "Wallet",
        type: "cash",
        currency: "PHP",
        balanceMinor: 12_000,
        balancesByCurrency: { PHP: 12_000, JPY: 150_000 },
        archived: false,
        system: false,
        interest: {
          enabled: true,
          annualRateBasisPoints: 500,
          frequency: "monthly",
          payDay: 15,
        },
      },
    ]);
    expect(result.budgets).toEqual([
      {
        categoryId: "category-1",
        categoryName: "Dining",
        categoryColor: "#123456",
        month: "2026-08-01",
        limitMinor: 50_000,
      },
    ]);
  });

  it("reads a month's budgets with spent totals and editable categories", async () => {
    const database = {
      getAllAsync: jest
        .fn()
        .mockResolvedValueOnce([
          {
            id: "budget-1",
            category_id: "category-1",
            category_name: "Dining",
            category_color: "#123456",
            month: "2026-08-01",
            limit_minor: 50_000,
            sync_state: "synced",
          },
        ])
        .mockResolvedValueOnce([{ category_id: "category-1", spent_minor: 25_000 }])
        .mockResolvedValueOnce([
          {
            id: "category-1",
            name: "Dining",
            kind: "expense",
            color: "#123456",
            pending: 0,
          },
          {
            id: "category-2",
            name: "Groceries",
            kind: "expense",
            color: "#0F766E",
            pending: 0,
          },
        ]),
    };

    const result = await new LocalWorkspaceRepository(database as never).getBudgetPlan({
      scope: "month",
      month: "2026-08-01",
    });
    expect(result.budgets).toEqual([
      {
        id: "budget-1",
        categoryId: "category-1",
        categoryName: "Dining",
        categoryColor: "#123456",
        limitMinor: 50_000,
        spentMinor: 25_000,
        source: "month",
        syncState: "synced",
      },
    ]);
    expect(result.categories).toEqual([
      {
        id: "category-1",
        name: "Dining",
        kind: "expense",
        color: "#123456",
        iconEmoji: "🍔",
        pending: false,
      },
      {
        id: "category-2",
        name: "Groceries",
        kind: "expense",
        color: "#0F766E",
        iconEmoji: "🛒",
        pending: false,
      },
    ]);
  });

  it("reads a month over its every-month defaults, and an occasion on its own day", async () => {
    const native = new DatabaseSync(":memory:");
    for (const migration of migrations) native.exec(migration.sql);
    native.exec(`
      INSERT INTO categories (
        id, name, kind, color, archived, system, origin, required_plan, locked,
        server_revision, sync_state
      ) VALUES
        ('food', 'Food', 'expense', '#e87ba4', 0, 0, 'custom', 'free', 0, 1, 'synced'),
        ('fun', 'Fun', 'expense', '#123456', 0, 0, 'custom', 'free', 0, 1, 'synced');
      INSERT INTO calendar_events (id, title, date) VALUES ('party', 'Mia birthday', '2026-08-15');
      INSERT INTO budgets (id, category_id, month, occasion_id, limit_minor, server_revision, sync_state)
      VALUES
        ('every-food', 'food', '0001-01-01', NULL, 100000, 1, 'synced'),
        ('every-fun', 'fun', '0001-01-01', NULL, 30000, 1, 'synced'),
        ('aug-food', 'food', '2026-08-01', NULL, 60000, 1, 'synced'),
        ('party-food', 'food', '0001-01-01', 'party', 80000, 1, 'synced');
      INSERT INTO transactions (id, category_id, date, description, amount_minor, currency, kind)
      VALUES
        ('cake', 'food', '2026-08-15', 'Cake', -50000, 'PHP', 'expense'),
        ('lunch', 'food', '2026-08-16', 'Lunch', -20000, 'PHP', 'expense');
    `);
    const database = {
      getAllAsync: async (source: string, ...params: unknown[]) =>
        native.prepare(source).all(...(params as SQLInputValue[])),
      getFirstAsync: async (source: string, ...params: unknown[]) =>
        native.prepare(source).get(...(params as SQLInputValue[])) ?? null,
    };
    const repository = new LocalWorkspaceRepository(database as never);

    const month = await repository.getBudgetPlan({ scope: "month", month: "2026-08-01" });
    const occasion = await repository.getBudgetPlan({ scope: "occasion", eventId: "party" });
    const occasions = await repository.getBudgetOccasions("2026-08-01");

    // August's own food limit wins; fun falls back to the every-month default.
    expect(month.budgets.map((b) => [b.categoryId, b.limitMinor, b.spentMinor, b.source])).toEqual([
      ["food", 60_000, 70_000, "month"],
      ["fun", 30_000, 0, "every-month"],
    ]);
    expect(occasion.event).toEqual({ id: "party", title: "Mia birthday", date: "2026-08-15" });
    expect(occasion.budgets.map((b) => [b.limitMinor, b.spentMinor])).toEqual([[80_000, 50_000]]);
    expect(occasions).toEqual([
      {
        eventId: "party",
        title: "Mia birthday",
        date: "2026-08-15",
        totalLimitMinor: 80_000,
        totalSpentMinor: 50_000,
      },
    ]);
  });

  it("offers plan-locked expense categories for a budget, as the web and Worker do", async () => {
    const native = new DatabaseSync(":memory:");
    for (const migration of migrations) native.exec(migration.sql);
    native.exec(`
      INSERT INTO categories (
        id, name, kind, color, archived, system, origin, required_plan, locked,
        server_revision, sync_state
      ) VALUES
        ('debt', 'Debt payment', 'expense', '#e34948', 0, 1, 'system', 'free', 0, 1, 'synced'),
        ('food', 'Food', 'expense', '#e87ba4', 0, 0, 'custom', 'zoption_pro', 1, 1, 'synced'),
        ('old', 'Old', 'expense', '#123456', 1, 0, 'custom', 'free', 0, 1, 'synced'),
        ('pay', 'Salary', 'income', '#2a78d6', 0, 0, 'starter', 'free', 0, 1, 'synced');
    `);
    const database = {
      getAllAsync: async (source: string, ...params: unknown[]) =>
        native.prepare(source).all(...(params as SQLInputValue[])),
    };

    const result = await new LocalWorkspaceRepository(database as never).getBudgetPlan({
      scope: "month",
      month: "2026-08-01",
    });

    expect(result.categories.map((category) => category.id)).toEqual(["debt", "food"]);
  });
});
