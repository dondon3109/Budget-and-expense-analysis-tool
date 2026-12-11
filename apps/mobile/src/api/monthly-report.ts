import {
  monthlyReportSettingsResponseSchema,
  type MonthlyReportSettings,
  type MonthlyReportSettingsInput,
} from "@zoption/shared";

import { apiRequest } from "./authenticated";

export interface MonthlyReportApi {
  accessToken: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** The monthly report email setting, which lives on the server like the web's. */
export function getMonthlyReportSettings(api: MonthlyReportApi): Promise<MonthlyReportSettings> {
  return apiRequest({
    ...api,
    path: "/api/app/monthly-report",
    method: "GET",
    fallback: "Zoption could not read your monthly report setting. Try again shortly.",
    decode: (value) => monthlyReportSettingsResponseSchema.parse(value),
  });
}

/** Only Budget and Pro can turn it on; the Worker answers `upgrade_required` on Free. */
export function updateMonthlyReportSettings(
  api: MonthlyReportApi,
  input: MonthlyReportSettingsInput,
): Promise<MonthlyReportSettings> {
  return apiRequest({
    ...api,
    path: "/api/app/monthly-report",
    method: "PUT",
    body: input,
    fallback: "Zoption could not save your monthly report setting. Try again shortly.",
    decode: (value) => monthlyReportSettingsResponseSchema.parse(value),
  });
}
