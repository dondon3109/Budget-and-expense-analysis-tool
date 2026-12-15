import { Fragment, type ReactNode } from "react";

import { LegalPageLayout } from "../../components/legal/LegalPageLayout";
import { appUrl, NEW_TAB } from "../../lib/appUrl";
import { formatPeso } from "../../lib/formatters";
import { BUDGET_CALCULATOR_SIGNUP_PATH } from "../../lib/siteEvents";
import { allocateBudget, DEFAULT_BUDGET_RULE_PERCENTAGES } from "@zoption/shared/budget-rule";
import { BUDGET_CALCULATOR_FAQ } from "./budgetCalculatorFaq";
import "./BudgetCalculatorPage.css";

export const BUDGET_CALCULATOR_LAST_UPDATED = "December 13, 2026";

/** The byline the finance guides use; no person is named until one is chosen. */
export const BUDGET_CALCULATOR_AUTHOR = "Zoption Personal Finance Team";

const EXAMPLE_INCOMES_MINOR = [
  1_500_000, 2_000_000, 2_500_000, 3_000_000, 4_000_000, 5_000_000, 6_000_000, 8_000_000,
  10_000_000,
];

/** Static apart from `calculator`, the Astro island that does the arithmetic. */
export function BudgetCalculatorPage({ calculator }: { calculator?: ReactNode }) {
  return (
    <LegalPageLayout
      title="50/30/20 Budget Calculator for Philippine Pesos"
      summary="The 50/30/20 rule splits your take-home pay into 50% for needs, 30% for wants and 20% for savings. On a ₱30,000 monthly salary that is ₱15,000, ₱9,000 and ₱6,000. Enter your own pay below for exact peso amounts and per-payday estimates; nothing you type leaves your browser."
      lastUpdated={BUDGET_CALCULATOR_LAST_UPDATED}
      author={BUDGET_CALCULATOR_AUTHOR}
    >
      {calculator}

      <h2>How to use this 50/30/20 calculator</h2>
      <ol>
        <li>Enter your monthly take-home pay.</li>
        <li>Pick a split, or adjust the percentages yourself.</li>
        <li>Read the monthly and per-payday amounts for needs, wants, and savings.</li>
      </ol>

      <h2>50/30/20 budget examples in pesos</h2>
      <table className="calc-table">
        <thead>
          <tr>
            <th scope="col">Monthly take-home</th>
            <th scope="col">Needs (50%)</th>
            <th scope="col">Wants (30%)</th>
            <th scope="col">Savings (20%)</th>
            <th scope="col">Savings per payday (semi-monthly)</th>
          </tr>
        </thead>
        <tbody>
          {EXAMPLE_INCOMES_MINOR.map((incomeMinor) => {
            const example = allocateBudget(incomeMinor, DEFAULT_BUDGET_RULE_PERCENTAGES);
            return (
              <tr key={incomeMinor}>
                <th scope="row">{formatPeso(incomeMinor)}</th>
                <td>{formatPeso(example.needs)}</td>
                <td>{formatPeso(example.wants)}</td>
                <td>{formatPeso(example.savings)}</td>
                {/* Same halving as the calculator's per-payday estimate. */}
                <td>{formatPeso(Math.floor(example.savings / 2))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>How the 50/30/20 rule works in pesos</h2>
      <p>
        The rule is a starting frame, not a law. Take-home pay is split three ways: 50% for needs
        you cannot drop, 30% for wants you could drop, and 20% for savings and paying down debt
        faster than the minimum.
      </p>

      <h3>Use take-home pay, not gross salary</h3>
      <p>
        Budget from take-home pay, because SSS, Pag-IBIG, PhilHealth, and withholding tax are
        already gone before the money reaches you.
      </p>

      <h3>Where 13th month pay goes</h3>
      <p>
        Treat your 13th month pay and any bonus as savings or debt payoff rather than as spendable
        monthly income. It arrives once a year, and a budget that quietly assumes thirteen months
        will run short every January.
      </p>

      <h3>When to change the split</h3>
      <p>
        The percentages above are adjustable because the standard split is not universal. Filipino
        households often run needs well above 50% once rent, utilities, and transport are counted,
        especially in Metro Manila. If that is you, treat the target as a direction rather than a
        scorecard and move one percentage point at a time.
      </p>
      <p>
        Someone carrying high-interest credit card debt is better served by a larger savings bucket
        until that balance clears; someone with stable housing can often push savings higher.
      </p>

      <h2>Why centavo accuracy matters</h2>
      <p>
        Most calculators round each bucket independently and quietly drop the difference. Split
        ₱30,000.01 three ways and the naive result can lose a centavo, which sounds trivial until
        your ledger no longer matches your bank. Zoption stores money as whole centavos and does the
        same in this calculator, so the three buckets always sum to exactly what you entered.
      </p>

      <h2>50/30/20 calculator FAQ</h2>
      {BUDGET_CALCULATOR_FAQ.map((item) => (
        <Fragment key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
          {item.link ? (
            <p>
              <a href={item.link.href}>{item.link.label}</a>
            </p>
          ) : null}
        </Fragment>
      ))}

      <h2>Keep the split honest</h2>
      <p>
        A plan only survives contact with real spending. Import your BDO, BPI, or MariBank statement
        and Zoption will categorize it against the budget you just set, so you can see which bucket
        actually grew last month. See <a href="/import">what you can import</a>, read the{" "}
        <a href="/import/bdo-statement">BDO statement guide</a>, or work through the{" "}
        <a href="/guides/50-30-20-rule-pesos">50/30/20 rule in pesos</a>.
      </p>

      <p className="calc-cta">
        <a
          className="calc-cta-link"
          href={appUrl(BUDGET_CALCULATOR_SIGNUP_PATH)}
          data-site-event="budget_calculator_signup_clicked"
          {...NEW_TAB}
        >
          Track your budget in Zoption for free
        </a>
      </p>
    </LegalPageLayout>
  );
}
