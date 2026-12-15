// The monthly spending report email: a Budget or Pro workspace opts in, a Free workspace gets one
// sample a year, and every email carries a link that turns it off again without signing in.

import { z } from "zod";

/** Turns the monthly report email on or off. Only Budget and Pro can turn it on. */
export const monthlyReportSettingsSchema = z.object({ enabled: z.boolean() }).strict();
export type MonthlyReportSettingsInput = z.infer<typeof monthlyReportSettingsSchema>;

/**
 * The monthly report email setting. `enabled` is true only once the owner turned it on;
 * `paidPlan` says whether the workspace can, so a Free workspace is shown the upgrade notice.
 */
export const monthlyReportSettingsResponseSchema = z
  .object({ enabled: z.boolean(), paidPlan: z.boolean() })
  .strict();
export type MonthlyReportSettings = z.infer<typeof monthlyReportSettingsResponseSchema>;

/** The unsubscribe token in each report email: 32 random bytes as base64url. */
export const monthlyReportUnsubscribeTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);

export const monthlyReportUnsubscribeSchema = z
  .object({ token: monthlyReportUnsubscribeTokenSchema })
  .strict();
export type MonthlyReportUnsubscribeInput = z.infer<typeof monthlyReportUnsubscribeSchema>;
