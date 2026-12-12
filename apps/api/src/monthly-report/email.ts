import { escapeHtml } from "../account-email";
import type { MonthlyReportKind } from "../db/monthly-reports";
import {
  formatReportMoney,
  percentChange,
  sharePercent,
  type MonthlyReportSummary,
} from "./summary";

// Email clients ignore stylesheets and CSS variables, so the colors are the light theme's values
// from packages/web-common/src/styles/tokens.css, inlined.
const COLOR = {
  page: "#f1f3f2",
  surface: "#ffffff",
  surfaceSoft: "#f7f8f8",
  ink: "#0c1512",
  muted: "#545f5a",
  border: "#e2e6e4",
  brand: "#0a7556",
  brandSoft: "#dcf5eb",
  expenseText: "#ad3d12",
  incomeText: "#0a7556",
} as const;
const FONT = "Geist, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export interface MonthlyReportLinks {
  appUrl: string;
  /** Plan and billing in settings, for the Free sample's upgrade button. */
  upgradeUrl: string;
  unsubscribeUrl: string;
}

export interface RenderedReport {
  subject: string;
  html: string;
  text: string;
}

function changeLine(summary: MonthlyReportSummary): string {
  const change = percentChange(summary.expenseMinor, summary.previousExpenseMinor);
  if (change === null) return `No spending recorded in ${summary.period.previousLabel}.`;
  if (change === 0) return `About the same as ${summary.period.previousLabel}.`;
  const difference = formatReportMoney(
    Math.abs(summary.expenseMinor - summary.previousExpenseMinor),
    summary.currency,
  );
  return change > 0
    ? `${difference} more than ${summary.period.previousLabel} (up ${change}%).`
    : `${difference} less than ${summary.period.previousLabel} (down ${Math.abs(change)}%).`;
}

function categoryChange(expenseMinor: number, previousMinor: number): string {
  const change = percentChange(expenseMinor, previousMinor);
  if (change === null) return "New";
  if (change === 0) return "Same";
  return change > 0 ? `+${change}%` : `${change}%`;
}

const SAMPLE_UPGRADE_TEXT =
  "This is your free sample report for the year. Zoption Budget and Pro send it every month.";

/**
 * The report email. Every value that came from the workspace (category names) or the model (the
 * analysis) is escaped; the analysis is already plain text without links (`cleanAnalysis`). A
 * Free workspace's yearly `sample` adds an upgrade offer and says why it arrived.
 */
export function renderMonthlyReportEmail(
  summary: MonthlyReportSummary,
  analysis: string | null,
  links: MonthlyReportLinks,
  kind: MonthlyReportKind = "monthly",
): RenderedReport {
  const sample = kind === "sample";
  const reason = sample
    ? "You get one sample report a year on the Zoption Free plan."
    : "You get this email because you turned on monthly reports in Zoption.";
  const money = (minor: number) => formatReportMoney(minor, summary.currency);
  const net = summary.incomeMinor - summary.expenseMinor;
  const month = summary.period.label;
  const subject = `Your ${month} spending report`;
  const change = changeLine(summary);

  const categoryRows = [
    ...summary.topCategories.map((category) => ({
      name: category.name,
      spent: money(category.expenseMinor),
      share: `${sharePercent(category.expenseMinor, summary.expenseMinor)}%`,
      change: categoryChange(category.expenseMinor, category.previousExpenseMinor),
    })),
    ...(summary.otherExpenseMinor > 0
      ? [
          {
            name: "Everything else",
            spent: money(summary.otherExpenseMinor),
            share: `${sharePercent(summary.otherExpenseMinor, summary.expenseMinor)}%`,
            change: "",
          },
        ]
      : []),
  ];

  const text = [
    `Your ${month} spending report`,
    "",
    `Spent: ${money(summary.expenseMinor)}`,
    `Earned: ${money(summary.incomeMinor)}`,
    `${net >= 0 ? "Left over" : "Overspent"}: ${money(Math.abs(net))}`,
    change,
    "",
    ...(analysis
      ? [
          "Your month at a glance (written by AI)",
          analysis,
          "This summary was written by AI from the totals in this email. Check the figures in Zoption before acting on them.",
          "",
        ]
      : []),
    ...(categoryRows.length > 0
      ? [
          "Where your money went",
          ...categoryRows.map(
            (row) =>
              `- ${row.name}: ${row.spent} (${row.share} of spending${row.change ? `, ${row.change} vs ${summary.period.previousLabel}` : ""})`,
          ),
          "",
        ]
      : []),
    ...(sample ? [SAMPLE_UPGRADE_TEXT, `Get it every month: ${links.upgradeUrl}`, ""] : []),
    `Open Zoption: ${links.appUrl}`,
    "",
    reason,
    `Stop these emails: ${links.unsubscribeUrl}`,
  ].join("\n");

  const cell = `padding:10px 0;border-bottom:1px solid ${COLOR.border};font-size:14px;`;
  const stat = (label: string, value: string, color: string) => `
              <td width="33%" style="padding:12px;background:${COLOR.surfaceSoft};border-radius:10px;" valign="top">
                <div style="font-size:12px;color:${COLOR.muted};">${escapeHtml(label)}</div>
                <div style="font-size:20px;font-weight:700;color:${color};margin-top:4px;">${escapeHtml(value)}</div>
              </td>`;

  const analysisHtml = analysis
    ? `
          <tr><td style="padding:24px 32px 0;">
            <div style="background:${COLOR.brandSoft};border-radius:12px;padding:18px 20px;">
              <div style="font-size:13px;font-weight:700;color:${COLOR.brand};margin-bottom:8px;">Your month at a glance</div>
              ${analysis
                .split("\n\n")
                .map(
                  (paragraph) =>
                    `<p style="margin:0 0 10px;font-size:15px;line-height:1.55;color:${COLOR.ink};">${escapeHtml(paragraph)}</p>`,
                )
                .join("\n              ")}
              <p style="margin:6px 0 0;font-size:12px;line-height:1.4;color:${COLOR.muted};">Written by AI from the totals in this email. Check the figures in Zoption before acting on them.</p>
            </div>
          </td></tr>`
    : "";

  const categoriesHtml =
    categoryRows.length > 0
      ? `
          <tr><td style="padding:24px 32px 0;">
            <div style="font-size:16px;font-weight:700;color:${COLOR.ink};margin-bottom:4px;">Where your money went</div>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
              <tr>
                <td style="${cell}color:${COLOR.muted};font-size:12px;">Category</td>
                <td align="right" style="${cell}color:${COLOR.muted};font-size:12px;">Spent</td>
                <td align="right" style="${cell}color:${COLOR.muted};font-size:12px;">Share</td>
                <td align="right" style="${cell}color:${COLOR.muted};font-size:12px;">vs ${escapeHtml(summary.period.previousLabel.split(" ")[0] ?? "")}</td>
              </tr>${categoryRows
                .map(
                  (row) => `
              <tr>
                <td style="${cell}color:${COLOR.ink};">${escapeHtml(row.name)}</td>
                <td align="right" style="${cell}color:${COLOR.ink};font-weight:600;">${escapeHtml(row.spent)}</td>
                <td align="right" style="${cell}color:${COLOR.muted};">${escapeHtml(row.share)}</td>
                <td align="right" style="${cell}color:${COLOR.muted};">${escapeHtml(row.change)}</td>
              </tr>`,
                )
                .join("")}
            </table>
          </td></tr>`
      : "";

  const primaryButton = `display:inline-block;background:${COLOR.brand};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:10px;`;
  const secondaryButton = `display:inline-block;background:${COLOR.surface};color:${COLOR.brand};border:1px solid ${COLOR.border};text-decoration:none;font-weight:700;font-size:15px;padding:11px 21px;border-radius:10px;`;
  const upgradeHtml = sample
    ? `
          <tr><td style="padding:24px 32px 0;">
            <div style="border:1px solid ${COLOR.border};border-radius:12px;padding:18px 20px;">
              <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${COLOR.ink};">${escapeHtml(SAMPLE_UPGRADE_TEXT)}</p>
              <a href="${escapeHtml(links.upgradeUrl)}" style="${primaryButton}">Get it every month</a>
            </div>
          </td></tr>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${COLOR.page};font-family:${FONT};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.page};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${COLOR.surface};border:1px solid ${COLOR.border};border-radius:16px;">
          <tr><td style="padding:28px 32px 0;">
            <div style="font-size:13px;font-weight:700;color:${COLOR.brand};letter-spacing:0.02em;">${sample ? "ZOPTION SAMPLE REPORT" : "ZOPTION MONTHLY REPORT"}</div>
            <h1 style="margin:6px 0 0;font-size:24px;line-height:1.25;color:${COLOR.ink};">Your ${escapeHtml(month)} spending</h1>
          </td></tr>
          <tr><td style="padding:20px 32px 0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="6"><tr>${stat("Spent", money(summary.expenseMinor), COLOR.expenseText)}${stat("Earned", money(summary.incomeMinor), COLOR.incomeText)}${stat(net >= 0 ? "Left over" : "Overspent", money(Math.abs(net)), net >= 0 ? COLOR.ink : COLOR.expenseText)}
            </tr></table>
            <p style="margin:12px 0 0;font-size:14px;color:${COLOR.muted};">${escapeHtml(change)}</p>
          </td></tr>${analysisHtml}${categoriesHtml}${upgradeHtml}
          <tr><td style="padding:28px 32px;">
            <a href="${escapeHtml(links.appUrl)}" style="${sample ? secondaryButton : primaryButton}">Open Zoption</a>
          </td></tr>
      </table>
      <p style="max-width:560px;margin:16px auto 0;font-size:12px;line-height:1.5;color:${COLOR.muted};">${escapeHtml(reason)} <a href="${escapeHtml(links.unsubscribeUrl)}" style="color:${COLOR.muted};">Stop these emails</a></p>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}
