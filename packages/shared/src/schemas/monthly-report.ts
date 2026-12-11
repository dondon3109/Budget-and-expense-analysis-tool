// The monthly spending report email: a personal workspace opts in, and every email carries a
// link that turns it off again without signing in.

import { z } from "zod";

/** Whether the workspace gets the monthly spending report by email. Off until turned on. */
export const monthlyReportSettingsSchema = z.object({ enabled: z.boolean() }).strict();
export type MonthlyReportSettings = z.infer<typeof monthlyReportSettingsSchema>;

/** The unsubscribe token in each report email: 32 random bytes as base64url. */
export const monthlyReportUnsubscribeTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);

export const monthlyReportUnsubscribeSchema = z
  .object({ token: monthlyReportUnsubscribeTokenSchema })
  .strict();
export type MonthlyReportUnsubscribeInput = z.infer<typeof monthlyReportUnsubscribeSchema>;
