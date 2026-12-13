/**
 * One source for the 50/30/20 calculator FAQ: the page renders these strings and the route's
 * FAQPage JSON-LD is built from them, so the visible text and the markup match word for word.
 * A `link` renders after its answer on the page only; it is not part of the answer text.
 */
export interface BudgetCalculatorFaqItem {
  question: string;
  answer: string;
  link?: { href: string; label: string };
}

export const BUDGET_CALCULATOR_FAQ: readonly BudgetCalculatorFaqItem[] = [
  {
    question: "What is the 50/30/20 rule?",
    answer:
      "It splits your monthly take-home pay into three parts: 50% for needs, 30% for wants, and 20% for savings and debt payments above the minimum. It is a starting frame, and you can change the percentages to fit your rent, debt or family support.",
  },
  {
    question: "Should I use my gross salary or my take-home pay?",
    answer:
      "Use take-home pay. SSS, PhilHealth, Pag-IBIG and withholding tax are already deducted before the money reaches you, so budgeting from gross pay overstates what you can spend.",
  },
  {
    question: "Does the 50/30/20 rule work on a ₱18,000 salary?",
    answer:
      "On ₱18,000 the split is ₱9,000 for needs, ₱5,400 for wants and ₱3,600 for savings. If rent, utilities and transport already take more than ₱9,000, try the 60/20/20 or 70/20/10 split in the calculator and keep some savings in the plan rather than dropping it.",
  },
  {
    question: "Where should my 13th month pay go?",
    answer:
      "Treat it as a one-time amount for savings or paying down debt, not as monthly income. It arrives once a year, and a budget that counts it as spending money will run short in January.",
    link: {
      href: "/guides/budget-13th-month-pay-philippines",
      label: "How to budget your 13th month pay",
    },
  },
  {
    question: "What counts as a need?",
    answer:
      "Needs are the costs that keep your month running: rent or amortization, electricity, water, groceries, transport to work, medicine, minimum debt payments, and family support you have committed to.",
  },
  {
    question: "Should extra money go to debt or savings first?",
    answer:
      "Minimum payments are needs. Anything you pay above the minimum counts toward the 20%. If you carry high-interest credit card debt, a bigger savings-and-debt bucket until that balance is cleared usually serves you better.",
  },
];
