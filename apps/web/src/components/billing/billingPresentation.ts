import type { BillingCapability, BillingFeature, BillingResource } from "@zoption/shared";

export const capabilityLabels: Record<BillingCapability, string> = {
  ai_usage: "AI actions",
  file_import: "file imports",
  category_management: "custom category management",
  account_interest: "automatic interest",
  cashflow_analytics: "cashflow analytics",
  transaction_export: "transaction exports",
  monthly_report: "the monthly spending report email",
};

export const featureLabels: Record<BillingFeature, string> = {
  ai_usage: "AI actions",
  file_import: "file imports",
};

export const resourceLabels: Record<BillingResource, string> = {
  custom_category: "custom categories",
};

export function formatManilaDate(value: string, includeTime = false): string | undefined {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return undefined;

  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(includeTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: "Asia/Manila",
  }).format(date);
}
