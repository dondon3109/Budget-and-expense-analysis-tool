import { monthlyReportSettingsSchema, monthlyReportUnsubscribeSchema } from "@zoption/shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import type { MonthlyReportRepository } from "../db/monthly-reports";
import { parseInput, readJson } from "../request";
import type { AppEnvironment } from "../types";

/** The signed-in person's monthly report email opt-in under `/api/app/monthly-report`. */
export function createMonthlyReportRoutes(reports: MonthlyReportRepository) {
  const routes = new Hono<AppEnvironment>();

  routes.get("/", async (context) =>
    context.json(await reports.settings(context.env, context.get("tenant").tenantId)),
  );

  routes.put("/", async (context) => {
    const input = parseInput(
      monthlyReportSettingsSchema,
      await readJson(context),
      "Choose whether to get the monthly report email.",
    );
    return context.json(
      await reports.setEnabled(context.env, context.get("tenant").tenantId, input.enabled),
    );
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
