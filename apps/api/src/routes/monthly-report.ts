import {
  monthlyReportSettingsSchema,
  monthlyReportUnsubscribeSchema,
  type BillingCapability,
  type MonthlyReportSettings,
} from "@zoption/shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import { hasPaidPlan, paidPlanRequiredError } from "../billing/entitlements";
import type { MonthlyReportRepository } from "../db/monthly-reports";
import { parseInput, readJson } from "../request";
import type { AppEnvironment } from "../types";

/**
 * The signed-in person's monthly report email opt-in under `/api/app/monthly-report`. Only
 * Budget and Pro can turn it on; anyone can turn it off, which also stops the Free yearly sample.
 */
export function createMonthlyReportRoutes(reports: MonthlyReportRepository) {
  const routes = new Hono<AppEnvironment>();

  routes.get("/", async (context) => {
    const { tenantId } = context.get("tenant");
    const settings: MonthlyReportSettings = {
      enabled: await reports.enabled(context.env, tenantId),
      paidPlan: await hasPaidPlan(context.env, tenantId),
    };
    return context.json(settings);
  });

  routes.put("/", async (context) => {
    const { tenantId } = context.get("tenant");
    const input = parseInput(
      monthlyReportSettingsSchema,
      await readJson(context),
      "Choose whether to get the monthly report email.",
    );
    const paidPlan = await hasPaidPlan(context.env, tenantId);
    if (input.enabled && !paidPlan)
      throw paidPlanRequiredError("monthly_report" satisfies BillingCapability);
    const settings: MonthlyReportSettings = {
      enabled: await reports.setEnabled(context.env, tenantId, input.enabled),
      paidPlan,
    };
    return context.json(settings);
  });

  return routes;
}

/**
 * The unsubscribe link in each report email, under `/api/public/monthly-report`. It answers 204
 * whether or not the token matched, so it tells a guesser nothing.
 */
export function createPublicMonthlyReportRoutes(reports: MonthlyReportRepository) {
  const routes = new Hono<AppEnvironment>();

  routes.post("/unsubscribe", bodyLimit({ maxSize: 1024 }), async (context) => {
    const input = parseInput(
      monthlyReportUnsubscribeSchema,
      await readJson(context),
      "Use the link from your monthly report email.",
    );
    await reports.unsubscribe(context.env, input.token);
    return context.body(null, 204);
  });

  return routes;
}
