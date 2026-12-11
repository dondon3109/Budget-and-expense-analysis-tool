import {
  monthlyReportSettingsResponseSchema,
  workspaceSettingsSchema,
  type MonthlyReportSettings,
  type MonthlyReportSettingsInput,
  type WorkspaceSettings,
} from "@zoption/shared";

import type { AuthenticatedWorkspace } from "../workspace";
import { ApiRequestError } from "./errors";
import { apiUrl, requestJson } from "./transport";

export async function getWorkspaceSettings(
  workspace: AuthenticatedWorkspace,
): Promise<WorkspaceSettings> {
  return workspaceSettingsSchema.parse(await requestJson(workspace, "/api/app/settings"));
}

export async function updateWorkspaceSettings(
  workspace: AuthenticatedWorkspace,
  input: WorkspaceSettings,
): Promise<WorkspaceSettings> {
  return workspaceSettingsSchema.parse(
    await requestJson(workspace, "/api/app/settings", {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  );
}

export async function getMonthlyReportSettings(
  workspace: AuthenticatedWorkspace,
): Promise<MonthlyReportSettings> {
  return monthlyReportSettingsResponseSchema.parse(
    await requestJson(workspace, "/api/app/monthly-report"),
  );
}

export async function updateMonthlyReportSettings(
  workspace: AuthenticatedWorkspace,
  input: MonthlyReportSettingsInput,
): Promise<MonthlyReportSettings> {
  return monthlyReportSettingsResponseSchema.parse(
    await requestJson(workspace, "/api/app/monthly-report", {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  );
}

/** The unsubscribe link in a report email. Public: the token is the only credential. */
export async function unsubscribeMonthlyReport(token: string): Promise<void> {
  const response = await fetch(`${apiUrl}/api/public/monthly-report/unsubscribe`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!response.ok) {
    throw new ApiRequestError(
      "The monthly report email could not be turned off.",
      response.status,
      "monthly_report_unsubscribe_failed",
    );
  }
}
