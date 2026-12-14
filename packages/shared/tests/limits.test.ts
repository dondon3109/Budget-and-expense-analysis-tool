import { describe, expect, it } from "vitest";

import {
  BUDGET_AND_SUBSCRIPTION_MAX_MINOR,
  GOAL_AND_DEBT_MAX_MINOR,
  TRANSACTION_MAX_MINOR,
} from "../src/limits";
import { transactionInputSchema, transactionUpdateSchema } from "../src/schemas/ledger";
import {
  budgetLimitMinorSchema,
  debtInputSchema,
  debtUpdateSchema,
  financialGoalInputSchema,
  financialGoalUpdateSchema,
} from "../src/schemas/planning";
import { decimalMoneyStringSchema } from "../src/schemas/assistant";
import { subscriptionInputSchema } from "../src/schemas/subscriptions";
import {
  mobileSyncBudgetSnapshotSchema,
  mobileSyncDebtSnapshotSchema,
  mobileSyncGoalSnapshotSchema,
  mobileSyncPushOperationSchema,
  mobileSyncSubscriptionSnapshotSchema,
  mobileSyncTransactionSnapshotSchema,
} from "../src/sync";

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: number) =>
  schema.safeParse(value).success;

describe("money limits", () => {
  it("keeps the REST and sync caps on the same values", () => {
    const budgetOrSubscription = [
      budgetLimitMinorSchema,
      mobileSyncBudgetSnapshotSchema.shape.limitMinor,
      mobileSyncSubscriptionSnapshotSchema.shape.amountMinor,
      subscriptionInputSchema.shape.amountMinor,
    ];
    for (const field of budgetOrSubscription) {
      expect(accepts(field, BUDGET_AND_SUBSCRIPTION_MAX_MINOR)).toBe(true);
      expect(accepts(field, BUDGET_AND_SUBSCRIPTION_MAX_MINOR + 1)).toBe(false);
    }

    const goalOrDebt = [
      financialGoalInputSchema.shape.targetAmountMinor,
      financialGoalInputSchema.shape.currentAmountMinor,
      financialGoalUpdateSchema.shape.targetAmountMinor,
      financialGoalUpdateSchema.shape.currentAmountMinor,
      mobileSyncGoalSnapshotSchema.shape.targetAmountMinor,
      mobileSyncGoalSnapshotSchema.shape.currentAmountMinor,
      debtInputSchema.shape.balanceMinor,
      debtInputSchema.shape.minimumPaymentMinor,
      debtUpdateSchema.shape.balanceMinor,
      debtUpdateSchema.shape.minimumPaymentMinor,
      mobileSyncDebtSnapshotSchema.shape.balanceMinor,
      mobileSyncDebtSnapshotSchema.shape.minimumPaymentMinor,
    ];
    for (const field of goalOrDebt) {
      expect(accepts(field, GOAL_AND_DEBT_MAX_MINOR)).toBe(true);
      expect(accepts(field, GOAL_AND_DEBT_MAX_MINOR + 1)).toBe(false);
    }
  });

  it("caps assistant tool amounts, given in major units, at the same goal and debt limit", () => {
    const maxMajor = String(GOAL_AND_DEBT_MAX_MINOR / 100);
    expect(decimalMoneyStringSchema.safeParse(maxMajor).success).toBe(true);
    expect(decimalMoneyStringSchema.safeParse(`${maxMajor}.01`).success).toBe(false);
  });

  it("requires a positive balance to create a debt but allows a paid-off one afterwards", () => {
    // Deliberate: a new debt needs something owed, while an update or a synced snapshot can
    // record the balance reaching zero.
    expect(accepts(debtInputSchema.shape.balanceMinor, 0)).toBe(false);
    expect(accepts(debtUpdateSchema.shape.balanceMinor, 0)).toBe(true);
    expect(accepts(mobileSyncDebtSnapshotSchema.shape.balanceMinor, 0)).toBe(true);
  });

  describe("transaction amounts", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const income = (amountMinor: number) => ({
      kind: "income",
      date: "2026-12-01",
      description: "Salary",
      amountMinor,
      currency: "PHP",
      categoryId: id,
      accountId: id,
    });
    const transfer = (amountMinor: number) => ({
      kind: "transfer",
      date: "2026-12-01",
      amountMinor,
      currency: "PHP",
      categoryId: id,
      fromAccountId: id,
      toAccountId: "00000000-0000-4000-8000-000000000002",
    });

    it("caps a new transaction, a transfer, and an edited amount", () => {
      expect(transactionInputSchema.safeParse(income(TRANSACTION_MAX_MINOR)).success).toBe(true);
      expect(transactionInputSchema.safeParse(income(TRANSACTION_MAX_MINOR + 1)).success).toBe(
        false,
      );
      expect(transactionInputSchema.safeParse(transfer(TRANSACTION_MAX_MINOR)).success).toBe(true);
      expect(transactionInputSchema.safeParse(transfer(Number.MAX_SAFE_INTEGER)).success).toBe(
        false,
      );
      for (const amountMinor of [TRANSACTION_MAX_MINOR, -TRANSACTION_MAX_MINOR]) {
        expect(transactionUpdateSchema.safeParse({ amountMinor }).success).toBe(true);
      }
      for (const amountMinor of [TRANSACTION_MAX_MINOR + 1, -TRANSACTION_MAX_MINOR - 1]) {
        expect(transactionUpdateSchema.safeParse({ amountMinor }).success).toBe(false);
      }
    });

    it("keeps the sync push contract and stored rows uncapped so the Worker refuses one operation", () => {
      // An installed app may still queue an over-cap amount. Rejecting the whole push request
      // would block every other change in its batch, so the Worker refuses it per operation.
      const identity = {
        operationId: "00000000-0000-4000-8000-000000000010",
        idempotencyKey: "00000000-0000-4000-8000-000000000011",
        entityId: "00000000-0000-4000-8000-000000000012",
      };
      expect(
        mobileSyncPushOperationSchema.safeParse({
          ...identity,
          entityType: "transaction",
          operationType: "create",
          baseRevision: 0,
          payload: income(Number.MAX_SAFE_INTEGER),
        }).success,
      ).toBe(true);
      expect(
        mobileSyncPushOperationSchema.safeParse({
          ...identity,
          entityType: "transfer",
          operationType: "create",
          baseRevision: 0,
          payload: {
            fromTransactionId: "00000000-0000-4000-8000-000000000013",
            toTransactionId: "00000000-0000-4000-8000-000000000014",
            transfer: transfer(Number.MAX_SAFE_INTEGER),
          },
        }).success,
      ).toBe(true);
      // Rows written before the cap must still pull.
      expect(
        accepts(mobileSyncTransactionSnapshotSchema.shape.amountMinor, Number.MAX_SAFE_INTEGER),
      ).toBe(true);
    });
  });
});
