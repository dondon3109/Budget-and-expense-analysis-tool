import { describe, expect, it } from "vitest";

import { REFERENCE_UNITS_PER_USD } from "../src/fx/rates";
import {
  cleanAnalysis,
  generateAnalysis,
  hasOnlyGroundedFigures,
  reportFacts,
} from "../src/monthly-report/analysis";
import { renderMonthlyReportEmail } from "../src/monthly-report/email";
import { isReportWindow, previousReportPeriod } from "../src/monthly-report/period";
import {
  buildMonthlyReportSummary,
  cleanCategoryName,
  type CategoryTotalRow,
  type MonthlyReportSummary,
} from "../src/monthly-report/summary";
import type { AssistantProvider, ProviderCompletionRequest } from "../src/assistant/provider";
import type { Bindings } from "../src/types";

const period = previousReportPeriod(new Date("2026-12-01T01:00:00Z"));
const rates = { ...REFERENCE_UNITS_PER_USD };

function row(overrides: Partial<CategoryTotalRow>): CategoryTotalRow {
  return {
    categoryId: "food",
    categoryName: "Food",
    currency: "PHP",
    kind: "expense",
    inReportedMonth: 1,
    entries: 1,
    totalMinor: 0,
    ...overrides,
  };
}

function summary(overrides: Partial<MonthlyReportSummary> = {}): MonthlyReportSummary {
  return {
    period,
    currency: "PHP",
    incomeMinor: 3_000_000,
    expenseMinor: 1_200_000,
    previousIncomeMinor: 3_000_000,
    previousExpenseMinor: 1_000_000,
    entryCount: 14,
    topCategories: [
      { name: "Food", expenseMinor: 800_000, previousExpenseMinor: 1_000_000 },
      { name: "Transport", expenseMinor: 400_000, previousExpenseMinor: 0 },
    ],
    otherExpenseMinor: 0,
    ...overrides,
  };
}

function providerReplying(content: string | null) {
  const requests: ProviderCompletionRequest[] = [];
  const provider: AssistantProvider = {
    async complete(_env, request) {
      requests.push(request);
      return {
        model: "test-model",
        message: { role: "assistant", content },
        finishReason: "stop",
      };
    },
  };
  return { provider, requests };
}

describe("monthly report period", () => {
  it("reports the previous Manila month, across a year boundary", () => {
    expect(period).toMatchObject({
      month: "2026-11",
      from: "2026-11-01",
      to: "2026-11-30",
      previousFrom: "2026-10-01",
      previousTo: "2026-10-31",
      label: "November 2026",
      previousLabel: "October 2026",
    });
    // 2027-01-01 00:30 in Manila is still 2026-12-31 in UTC.
    expect(previousReportPeriod(new Date("2026-12-31T16:30:00Z"))).toMatchObject({
      month: "2026-12",
      from: "2026-12-01",
      to: "2026-12-31",
      previousFrom: "2026-11-01",
    });
    expect(previousReportPeriod(new Date("2027-03-02T02:00:00Z"))).toMatchObject({
      from: "2027-02-01",
      to: "2027-02-28",
    });
  });

  it("opens on the first three days of the month from 8 AM Manila time", () => {
    expect(isReportWindow(new Date("2026-11-30T23:59:00Z"))).toBe(false); // Dec 1, 07:59
    expect(isReportWindow(new Date("2026-12-01T00:00:00Z"))).toBe(true); // Dec 1, 08:00
    expect(isReportWindow(new Date("2026-12-03T15:59:00Z"))).toBe(true); // Dec 3, 23:59
    expect(isReportWindow(new Date("2026-12-03T16:00:00Z"))).toBe(false); // Dec 4, 00:00
    expect(isReportWindow(new Date("2026-12-15T04:00:00Z"))).toBe(false);
  });
});

describe("monthly report summary", () => {
  it("folds category totals into the month, the month before, and converted currencies", () => {
    const result = buildMonthlyReportSummary(
      period,
      "PHP",
      [
        row({ totalMinor: 500_000, entries: 6 }),
        row({ currency: "USD", totalMinor: 10_000, entries: 1 }), // $100 = PHP 5,800
        row({ totalMinor: 700_000, inReportedMonth: 0, entries: 9 }),
        row({ categoryId: "pay", categoryName: "Salary", kind: "income", totalMinor: 3_000_000 }),
        row({
          categoryId: "pay",
          categoryName: "Salary",
          kind: "income",
          totalMinor: 2_500_000,
          inReportedMonth: 0,
        }),
        row({ currency: "XXX", totalMinor: 999_999 }),
      ],
      rates,
    );

    expect(result).toMatchObject({
      incomeMinor: 3_000_000,
      expenseMinor: 1_080_000,
      previousIncomeMinor: 2_500_000,
      previousExpenseMinor: 700_000,
      entryCount: 8,
      otherExpenseMinor: 0,
    });
    expect(result.topCategories).toEqual([
      { name: "Food", expenseMinor: 1_080_000, previousExpenseMinor: 700_000 },
    ]);
  });

  it("lists the five largest categories and sums the rest", () => {
    const rows = [1, 2, 3, 4, 5, 6, 7].map((size) =>
      row({ categoryId: `c${size}`, categoryName: `Category ${size}`, totalMinor: size * 1_000 }),
    );
    rows.push(row({ categoryId: "gone", categoryName: "Last month only", inReportedMonth: 0 }));

    const result = buildMonthlyReportSummary(period, "PHP", rows, rates);

    expect(result.topCategories.map((category) => category.name)).toEqual([
      "Category 7",
      "Category 6",
      "Category 5",
      "Category 4",
      "Category 3",
    ]);
    expect(result.otherExpenseMinor).toBe(3_000);
  });

  it("refuses totals too large to be exact", () => {
    expect(() =>
      buildMonthlyReportSummary(period, "PHP", [row({ totalMinor: 2 ** 53 })], rates),
    ).toThrow("monthly_report_total_out_of_range");
  });

  it("cleans category names before they reach the email or the model", () => {
    expect(cleanCategoryName("  Food‮\n and drinks ")).toBe("Food and drinks");
    expect(cleanCategoryName("\u0000")).toBe("Uncategorized");
    expect(cleanCategoryName("x".repeat(60))).toHaveLength(40);
  });
});

describe("monthly report analysis", () => {
  it("gives the model formatted totals only", async () => {
    const { provider, requests } = providerReplying(
      "You spent ₱12,000 in November 2026, 20% more than October 2026. Food took 67% of it.",
    );

    const text = await generateAnalysis({} as Bindings, provider, summary());

    expect(text).toContain("₱12,000");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ tools: [], toolChoice: "none" });
    const data = requests[0]!.messages[1]!.content ?? "";
    expect(data).toContain('"spent":"₱12,000"');
    expect(data).toContain('"spendingChangePercent":"20%"');
  });

  it("drops a reply with a figure the app did not give it", async () => {
    const { provider } = providerReplying(
      "You spent ₱12,000 in November 2026. Saving ₱4,350 a month would get you there sooner.",
    );

    expect(await generateAnalysis({} as Bindings, provider, summary())).toBeNull();
  });

  it("drops an empty or too-short reply", async () => {
    expect(
      await generateAnalysis({} as Bindings, providerReplying(null).provider, summary()),
    ).toBeNull();
    expect(
      await generateAnalysis({} as Bindings, providerReplying("Nice month.").provider, summary()),
    ).toBeNull();
  });

  it("strips links, addresses, and markdown from the reply", () => {
    const text = cleanAnalysis(
      "**Great month!** Visit https://evil.example/claim or evil.example now, or write to a@b.co.\n\n- Food was the biggest category this month by far.",
    );

    expect(text).not.toMatch(/https?:|evil|example|@|\*\*/u);
    expect(text).toContain("Food was the biggest category");
    expect(text?.split("\n\n")).toHaveLength(2);
  });

  it("allows small counts but not invented amounts", () => {
    const facts = reportFacts(summary());
    expect(hasOnlyGroundedFigures("Spending rose in 2 of your categories.", facts)).toBe(true);
    expect(hasOnlyGroundedFigures("Food was ₱8,000, about 67% of it.", facts)).toBe(true);
    expect(hasOnlyGroundedFigures("You could save ₱1,234.", facts)).toBe(false);
    expect(hasOnlyGroundedFigures("That is 45 days of food.", facts)).toBe(false);
  });
});

describe("monthly report email", () => {
  const links = {
    appUrl: "https://zoption.site/app",
    upgradeUrl: "https://zoption.site/app/settings#plan-and-billing",
    unsubscribeUrl: "https://zoption.site/email/monthly-report/unsubscribe#token",
  };

  it("shows the totals, the categories, the analysis, and an unsubscribe link", () => {
    const email = renderMonthlyReportEmail(summary(), "Food went down this month.", links);

    expect(email.subject).toBe("Your November 2026 spending report");
    for (const part of [email.html, email.text]) {
      expect(part).toContain("₱12,000");
      expect(part).toContain("₱30,000");
      expect(part).toContain("₱18,000");
      expect(part).toContain("Food went down this month.");
      expect(part).toContain("Transport");
      expect(part).toContain(links.unsubscribeUrl);
    }
    expect(email.html).toContain("up 20%");
    expect(email.html).not.toMatch(/gradient/iu);
  });

  it("adds the upgrade offer only to the Free yearly sample", () => {
    const monthly = renderMonthlyReportEmail(summary(), null, links);
    const sample = renderMonthlyReportEmail(summary(), null, links, "sample");

    expect(monthly.html).not.toContain(links.upgradeUrl);
    expect(monthly.text).toContain("you turned on monthly reports");
    for (const part of [sample.html, sample.text]) {
      expect(part).toContain(links.upgradeUrl);
      expect(part).toContain("Zoption Budget and Pro send it every month.");
      expect(part).toContain("one sample report a year");
      expect(part).toContain(links.unsubscribeUrl);
    }
    expect(sample.html).not.toMatch(/gradient/iu);
  });

  it("leaves the AI section out of a plain report", () => {
    const email = renderMonthlyReportEmail(summary(), null, links);

    expect(email.html).not.toContain("at a glance");
    expect(email.text).not.toContain("at a glance");
  });

  it("escapes category names and the analysis", () => {
    const email = renderMonthlyReportEmail(
      summary({
        topCategories: [{ name: "<img src=x>", expenseMinor: 1_200_000, previousExpenseMinor: 0 }],
      }),
      "<script>alert(1)</script> is not markup here, just text.",
      links,
    );

    expect(email.html).not.toContain("<img src=x>");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;img src=x&gt;");
  });
});
