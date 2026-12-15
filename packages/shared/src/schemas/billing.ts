// Paid plan checkout, sponsored seats, and billing response contracts.

import { z } from "zod";

import {
  billingCheckoutProviders,
  billingFeatures,
  billingIntervals,
  billingProviders,
  billingUsagePeriodKinds,
  proEntitlementSources,
} from "../billing";
import {
  billingPlanKeys,
  billingTiers,
  familyBillingPlans,
  familyPlanStates,
  personalBillingPlans,
} from "../plans";

const billingIntervalSchema = z.enum(billingIntervals);

export const billingCheckoutRequestSchema = z
  .object({
    plan: z.enum(personalBillingPlans),
    interval: billingIntervalSchema,
    provider: z.enum(billingCheckoutProviders),
  })
  .strict();

export type BillingCheckoutRequest = z.infer<typeof billingCheckoutRequestSchema>;

export const familyBillingCheckoutRequestSchema = z
  .object({
    plan: z.enum(familyBillingPlans),
    interval: billingIntervalSchema,
    provider: z.enum(billingCheckoutProviders),
  })
  .strict();

export type FamilyBillingCheckoutRequest = z.infer<typeof familyBillingCheckoutRequestSchema>;

/** Switch the plan or interval of the subscription already paid for. */
export const billingPlanChangeRequestSchema = z
  .object({ plan: z.enum(billingPlanKeys), interval: billingIntervalSchema })
  .strict();

export type BillingPlanChangeRequest = z.infer<typeof billingPlanChangeRequestSchema>;

export const billingPlanChangeResponseSchema = z
  .object({
    /** `scheduled` is a downgrade waiting for the period to end. */
    outcome: z.enum(["applied", "scheduled", "approval_required"]),
    /** PayPal only: a PayPal-balance subscriber approves the new price there. */
    approvalUrl: z.string().url().nullable(),
  })
  .strict();

export type BillingPlanChangeResponse = z.infer<typeof billingPlanChangeResponseSchema>;

export const sponsoredSeatEmailRequestSchema = z
  .object({ email: z.string().trim().email().max(320) })
  .strict();

export type SponsoredSeatEmailRequest = z.infer<typeof sponsoredSeatEmailRequestSchema>;

export const sponsoredSeatSlotSchema = z.coerce.number().int().min(1).max(5);

// Billing response contracts shared by the mobile client for the online-only
// surfaces.

export const billingUsageSchema = z
  .object({
    feature: z.enum(billingFeatures),
    used: z.number().int().min(0),
    limit: z.number().int().min(0),
    periodKind: z.enum(billingUsagePeriodKinds),
    periodStartedAt: z.iso.datetime().nullable(),
    resetsAt: z.iso.datetime().nullable(),
  })
  .strict();

export const billingResourceAllowanceSchema = z
  .object({
    resource: z.enum(["custom_category"]),
    used: z.number().int().min(0),
    limit: z.number().int().min(0).nullable(),
  })
  .strict();

const billingSubscriptionStatusSchema = z.enum([
  "active",
  "trialing",
  "past_due",
  "paused",
  "canceled",
]);

const billingPendingCheckoutSchema = z
  .object({
    provider: z.enum(billingCheckoutProviders),
    plan: z.enum(billingPlanKeys),
    interval: billingIntervalSchema,
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
  })
  .strict();

const billingPendingChangeSchema = z
  .object({
    plan: z.enum(billingPlanKeys),
    interval: billingIntervalSchema,
    effectiveAt: z.iso.datetime(),
  })
  .strict();

export const billingSummaryResponseSchema = z
  .object({
    plan: z.enum(billingTiers),
    entitlementSource: z.enum(proEntitlementSources).nullable(),
    subscriptionPlan: z.enum(personalBillingPlans).nullable(),
    provider: z.enum(billingProviders).nullable(),
    status: billingSubscriptionStatusSchema.nullable(),
    interval: billingIntervalSchema.nullable(),
    /**
     * Present only when the subscription is on the weekly Budget launch promo plan, which renews
     * at the promo price after the promo ends. The Worker omits it otherwise, because mobile builds
     * from before this field parse the summary strictly and would reject an unknown key.
     */
    onLaunchPromo: z.literal(true).optional(),
    currentPeriodEndsAt: z.iso.datetime().nullable(),
    scheduledChangeAt: z.iso.datetime().nullable(),
    cancelAtPeriodEnd: z.boolean(),
    pendingChange: billingPendingChangeSchema.nullable(),
    pendingCheckout: billingPendingCheckoutSchema.nullable(),
    coveredBy: z
      .object({
        familyId: z.string().min(1).max(128),
        familyName: z.string().min(1).max(200),
        plan: z.enum(familyBillingPlans),
      })
      .strict()
      .nullable(),
    canCheckout: z.boolean(),
    canChangePlan: z.boolean(),
    canManageBilling: z.boolean(),
    canManageSponsoredSeats: z.boolean(),
    nonTerminalSubscriptionCount: z.number().int().min(0),
    usages: z.array(billingUsageSchema).max(10),
    allowances: z.array(billingResourceAllowanceSchema).max(10),
  })
  .strict();

/**
 * The Supabase Auth admin user lookup. Only the sign-in address and the test account flag are
 * read; the rest of the record is Supabase's to change, so unknown keys are allowed. Older API
 * versions nest it in `user`.
 *
 * `app_metadata.test_account: true` marks a release test account (docs/deployment.md, "Preview
 * release"), which gets no account emails. Only the service role can write `app_metadata`, so a
 * user cannot set it on themselves. Any other value, or a malformed `app_metadata`, reads as a
 * real account, so a bad flag never costs a real user their emails.
 */
const supabaseAdminUserEmailSchema = z.object({
  email: z.email(),
  app_metadata: z
    .object({ test_account: z.boolean().optional().catch(undefined) })
    .optional()
    .catch(undefined),
});
export const supabaseAdminUserResponseSchema = z.union([
  z.object({ user: supabaseAdminUserEmailSchema }),
  supabaseAdminUserEmailSchema,
]);

export const billingProviderConfigResponseSchema = z
  .object({
    provider: z.literal("paypal"),
    clientId: z.string().trim().min(1).max(512),
    environment: z.enum(["sandbox", "production"]),
  })
  .strict();

export type BillingProviderConfig = z.infer<typeof billingProviderConfigResponseSchema>;

export const billingCheckoutResponseSchema = z
  .object({
    approvalUrl: z.string().url(),
    /** PayPal only: its SDK opens the subscription it names. A Dodo checkout is a redirect. */
    subscriptionId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export type BillingCheckoutResponse = z.infer<typeof billingCheckoutResponseSchema>;

/**
 * A family's plan as its owner sees it in Family settings. `unpaid` was never paid for (the
 * owner uses it alone, invites wait for a plan); `lapsed` was paid and ended, so it is read-only.
 */
export const familyBillingSummaryResponseSchema = z
  .object({
    state: z.enum(familyPlanStates),
    plan: z.enum(familyBillingPlans).nullable(),
    interval: billingIntervalSchema.nullable(),
    provider: z.enum(billingProviders).nullable(),
    status: billingSubscriptionStatusSchema.nullable(),
    currentPeriodEndsAt: z.iso.datetime().nullable(),
    cancelAtPeriodEnd: z.boolean(),
    /** False when a previous owner pays: the plan ends with their period. */
    paidByYou: z.boolean(),
    pendingChange: billingPendingChangeSchema.nullable(),
    pendingCheckout: billingPendingCheckoutSchema.nullable(),
    canCheckout: z.boolean(),
    canChangePlan: z.boolean(),
  })
  .strict();

export type FamilyBillingSummary = z.infer<typeof familyBillingSummaryResponseSchema>;

export const billingCancelResponseSchema = z
  .object({ cancellationRequested: z.literal(true) })
  .strict();

export const billingReconciliationResponseSchema = z
  .object({
    outcome: z.enum(["confirmed", "pending", "review_required", "closed", "none"]),
    summary: billingSummaryResponseSchema,
  })
  .strict();

/**
 * A Google Play subscription purchase the Play build reports after buying and on every app open.
 * The API reads the purchase from Google, so these fields only name it; none is trusted.
 */
export const googlePlayPurchaseRequestSchema = z
  .object({
    productId: z.string().trim().min(1).max(100),
    basePlanId: z.string().trim().min(1).max(100),
    purchaseToken: z.string().trim().min(1).max(4096),
  })
  .strict();

export type GooglePlayPurchaseRequest = z.infer<typeof googlePlayPurchaseRequestSchema>;

/**
 * `applied`: Google confirmed the purchase and `subscription` is what Zoption now records.
 * `pending`: the buyer's payment is still pending in Play, so nothing is granted yet.
 */
export const googlePlayPurchaseResponseSchema = z
  .object({
    outcome: z.enum(["applied", "pending"]),
    subscription: z
      .object({
        plan: z.enum(billingPlanKeys),
        interval: billingIntervalSchema,
        status: billingSubscriptionStatusSchema,
        currentPeriodEndsAt: z.iso.datetime().nullable(),
        cancelAtPeriodEnd: z.boolean(),
      })
      .strict()
      .nullable(),
  })
  .strict();

export type GooglePlayPurchaseResponse = z.infer<typeof googlePlayPurchaseResponseSchema>;

/** The value the app passes to Play Billing as `obfuscatedAccountId` for the signed-in person. */
export const googlePlayAccountResponseSchema = z
  .object({ obfuscatedAccountId: z.string().regex(/^[0-9a-f]{64}$/) })
  .strict();

export type GooglePlayAccountResponse = z.infer<typeof googlePlayAccountResponseSchema>;
