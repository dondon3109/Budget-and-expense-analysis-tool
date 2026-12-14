import {
  goalConfigFor,
  OPENING_BALANCE_CATEGORY_SYSTEM_KEY,
  personalBillingPlans,
  type GoalCtaAction,
} from "@zoption/shared";
import type {
  AccountBalanceSummaryItem,
  CashflowTrendView,
  TransactionListQuery,
} from "@zoption/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowUpRight,
  FileSpreadsheet,
  PiggyBank,
  Plus,
  Receipt,
  SlidersHorizontal,
} from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useAccountMutations } from "../components/dashboard/useAccountMutations";
import { useBillingSummary } from "../hooks/useBillingSummary";
import { AdjustBalanceModal } from "../components/account/AdjustBalanceModal";
import { Skeleton, SkeletonStatus } from "../components/common/Skeleton";
import {
  PlanCheckoutDialog,
  personalCheckoutUnavailable,
  suggestedPersonalPlan,
} from "../components/billing/PlanCheckoutDialog";
import { AddTransactionDialog } from "../components/dashboard/AddTransactionDialog";
import { AccountsPanel } from "../components/dashboard/AccountsPanel";
import { ShareLinkModal } from "../components/sharing/ShareLinkModal";
import { BudgetProgress } from "../components/dashboard/BudgetProgress";
import { DashboardTransactionHistory } from "../components/dashboard/DashboardTransactionHistory";
import { GoalChecklist, GoalCtaButton } from "../components/dashboard/GoalChecklist";
import { PreferenceSuggestions } from "../components/dashboard/PreferenceSuggestions";
import { MonthlyReportUpsell } from "../components/dashboard/MonthlyReportUpsell";
import { GoalsSubscriptionPanel } from "../components/dashboard/GoalsSubscriptionPanel";
import {
  amountsLeadingWith,
  OverviewStat,
  OverviewStatBar,
  type OverviewStatItem,
} from "../components/dashboard/OverviewStatBar";
import { QuickStartTutorial } from "../components/dashboard/QuickStartTutorial";
import { SafeToSpendCard } from "../components/dashboard/SafeToSpendCard";
import { SpreadsheetMigrationWizard } from "../components/onboarding/SpreadsheetMigrationWizard";
import { useInitialDashboardExperience } from "../components/dashboard/InitialDashboardExperienceProvider";
import { MonthlyTrend } from "../components/dashboard/MonthlyTrend";
import { SpendingByCategory } from "../components/dashboard/SpendingByCategory";
import { MonthSelector } from "../components/month/MonthSelector";
import { JustYouCard } from "../components/family/JustYouCard";
import { RemittanceCard } from "../components/family/RemittanceCard";
import { SharedBalancesCard } from "../components/family/SharedBalancesCard";
import { useActiveWorkspace } from "../components/layout/ActiveWorkspaceProvider";
import { AppShell } from "../components/layout/AppShell";
import { usePrivateAppStartupReadiness } from "../components/layout/PrivateAppStartupGate";
import { getCashflowTrend, getDashboard, getTransferFeeInsight } from "../lib/api";
import {
  currentMonth,
  daysInMonth,
  isMonth,
  localIsoDate,
  monthStart,
  shiftMonth,
} from "../lib/calendar";
import {
  calculatePercentageChange,
  categoryRangePeriod,
  isDashboardEmpty,
  trendState,
  type CategoryRange,
} from "../lib/dashboard";
import { formatFullMonth, formatMonth } from "../lib/formatters";
import { queryKeys } from "../lib/queryKeys";
import { useFamily, useMyBalanceShares } from "../queries/families";
import { useGoalProfile } from "../queries/goalProfile";
import { useDismissQuickStart, useQuickStartState } from "../queries/onboarding";
import { transactionsQueryOptions } from "../queries/transactions";
import "./DashboardPage.css";
// AccountsPanel.css holds the account rules that used to close DashboardPage.css, so it loads
// right after it to keep the cascade order.
import "../components/dashboard/AccountsPanel.css";

const dashboardHistoryPageSize = 8;

export function DashboardPage() {
  const { hasCompletedInitialDashboardExperience } = useInitialDashboardExperience();
  const reportStartupReadiness = usePrivateAppStartupReadiness();
  // Personal-only parts (plan, goals, setup guides, public links) stay out of a family's home.
  const { personal, workspace, family, workspaces } = useActiveWorkspace();
  const myBalanceShares = useMyBalanceShares(personal).data ?? [];
  const sharedTo = (accountId: string) =>
    myBalanceShares.flatMap((share) => {
      const name = workspaces.find((item) => item.id === share.familyId)?.name;
      return share.accountId === accountId && name ? [name] : [];
    });
  const dashboardHeadingRef = useRef<HTMLHeadingElement>(null);
  const shouldRestoreDashboardFocusRef = useRef(!hasCompletedInitialDashboardExperience);
  const accountMutations = useAccountMutations(workspace);
  const [adjustingAccount, setAdjustingAccount] = useState<AccountBalanceSummaryItem>();
  const [sharingAccount, setSharingAccount] = useState<AccountBalanceSummaryItem>();
  const [chosenCashflowView, setCashflowView] = useState<CashflowTrendView>();
  const billingSummary = useBillingSummary(personal);
  const isPaid = billingSummary.data !== undefined && billingSummary.data.plan !== "free";
  // Longer views need a paid plan on the workspace itself, and a family's comes from its own plan.
  const cashflowView = chosenCashflowView ?? (isPaid && !family ? "monthly" : "weekly");
  const [historyPage, setHistoryPage] = useState(1);
  const [isProCheckoutOpen, setIsProCheckoutOpen] = useState(false);
  const [migrationWizardOpen, setMigrationWizardOpen] = useState(false);
  const [addTransactionOpen, setAddTransactionOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const personalGoal = useGoalProfile(personal).data?.goal ?? null;
  const goal = family ? null : personalGoal;
  const quickStartQuery = useQuickStartState(personal, !family);
  const dismissQuickStart = useDismissQuickStart(personal);
  const familyDetail = useFamily(family?.role === "owner" ? workspace : undefined).data;
  const goalConfig = goalConfigFor(goal);
  const subscribeTriggerRef = useRef<HTMLElement | null>(null);
  const handledPostAuthCheckoutIntentRef = useRef(false);

  useEffect(() => {
    if (searchParams.get("wizard") === "true") {
      setMigrationWizardOpen(true);
    }
  }, [searchParams]);
  const today = localIsoDate();
  const currentDashboardMonth = currentMonth();
  const requestedMonth = searchParams.get("month");
  const summaryMonth =
    isMonth(requestedMonth) && requestedMonth <= currentDashboardMonth
      ? requestedMonth
      : currentDashboardMonth;
  const summaryPeriod = {
    from: monthStart(summaryMonth),
    to: `${summaryMonth}-${String(daysInMonth(summaryMonth)).padStart(2, "0")}`,
  };
  const previousSummaryMonth = shiftMonth(summaryMonth, -1);
  const previousSummaryPeriod = {
    from: monthStart(previousSummaryMonth),
    to: `${previousSummaryMonth}-${String(daysInMonth(previousSummaryMonth)).padStart(2, "0")}`,
  };
  const anchorDate = summaryMonth === currentDashboardMonth ? today : summaryPeriod.to;
  const selectedMonthLabel = formatFullMonth(summaryMonth);
  const [categoryRange, setCategoryRange] = useState<CategoryRange>("month");
  const [categoryMonth, setCategoryMonth] = useState(summaryMonth);
  const categoryPeriod = categoryRangePeriod(categoryRange, categoryMonth, currentDashboardMonth);
  // The page summary already holds the selected month, so only other periods need a fetch.
  const categoryUsesSummary = categoryRange === "month" && categoryMonth === summaryMonth;
  const { data, isError, error, refetch } = useQuery({
    queryKey: queryKeys.dashboardSummary(workspace, summaryPeriod),
    queryFn: () => getDashboard(workspace, summaryPeriod),
    placeholderData: keepPreviousData,
  });
  const previousSummaryQuery = useQuery({
    queryKey: queryKeys.dashboardSummary(workspace, previousSummaryPeriod),
    queryFn: () => getDashboard(workspace, previousSummaryPeriod),
    enabled: data !== undefined,
  });
  const categorySummaryQuery = useQuery({
    queryKey: queryKeys.dashboardSummary(workspace, categoryPeriod),
    queryFn: () => getDashboard(workspace, categoryPeriod),
    enabled: !categoryUsesSummary,
  });
  const cashflowTrendQuery = useQuery({
    queryKey: queryKeys.cashflowTrend(workspace, { view: cashflowView, anchorDate }),
    queryFn: () => getCashflowTrend(workspace, { view: cashflowView, anchorDate }),
  });
  const transferFeeInsightQuery = useQuery({
    queryKey: queryKeys.transferFeeInsight(workspace),
    queryFn: () => getTransferFeeInsight(workspace),
  });
  const historyQuery: TransactionListQuery = {
    page: historyPage,
    pageSize: dashboardHistoryPageSize,
    sortBy: "date",
    sortDirection: "desc",
  };
  const transactionHistoryQuery = useQuery({
    ...transactionsQueryOptions(workspace, historyQuery),
    placeholderData: keepPreviousData,
  });
  const hasPostAuthCheckoutIntent = searchParams.get("proCheckout") === "open";
  const isAppReady = data !== undefined;
  const isAppSettled = isAppReady || isError;

  useEffect(() => {
    reportStartupReadiness(isAppSettled);
    return () => reportStartupReadiness(false);
  }, [isAppSettled, reportStartupReadiness]);

  useEffect(() => {
    if (!hasCompletedInitialDashboardExperience || !shouldRestoreDashboardFocusRef.current) {
      return undefined;
    }

    shouldRestoreDashboardFocusRef.current = false;
    const focusFrame = window.requestAnimationFrame(() => {
      const activeDialog = document.querySelector('[role="dialog"][aria-modal="true"]');
      if (!activeDialog) dashboardHeadingRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(focusFrame);
  }, [hasCompletedInitialDashboardExperience]);

  useEffect(() => {
    if (!hasPostAuthCheckoutIntent) {
      handledPostAuthCheckoutIntentRef.current = false;
      return;
    }
    if (
      !hasCompletedInitialDashboardExperience ||
      !billingSummary.data ||
      isProCheckoutOpen ||
      handledPostAuthCheckoutIntentRef.current
    ) {
      return;
    }

    handledPostAuthCheckoutIntentRef.current = true;
    if (billingSummary.data.plan === "free") {
      setIsProCheckoutOpen(true);
      return;
    }

    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("proCheckout");
        return next;
      },
      { replace: true },
    );
  }, [
    billingSummary.data,
    hasCompletedInitialDashboardExperience,
    hasPostAuthCheckoutIntent,
    isProCheckoutOpen,
    setSearchParams,
  ]);

  function runGoalAction(action: GoalCtaAction) {
    if (action === "add_transaction") setAddTransactionOpen(true);
    else setMigrationWizardOpen(true);
  }

  function closeProCheckout() {
    setIsProCheckoutOpen(false);
    if (!hasPostAuthCheckoutIntent) return;

    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("proCheckout");
        return next;
      },
      { replace: true },
    );
  }

  if (isError) {
    return (
      <AppShell>
        <div className="full-page-status error-state" role="alert">
          <strong>The dashboard could not be loaded.</strong>
          <span>{error.message}</span>
          <button className="button primary" type="button" onClick={() => void refetch()}>
            Try again
          </button>
        </div>
      </AppShell>
    );
  }
  if (!data) {
    return hasCompletedInitialDashboardExperience ? (
      <AppShell>
        <div className="dashboard-page dashboard-refetch-skeleton">
          <SkeletonStatus label="Refreshing your dashboard" className="dashboard-refetch-grid">
            <Skeleton height={124} radius="var(--radius-md)" />
            <Skeleton height={124} radius="var(--radius-md)" />
            <Skeleton height={124} radius="var(--radius-md)" />
            <Skeleton height={280} radius="var(--radius-lg)" />
          </SkeletonStatus>
        </div>
      </AppShell>
    ) : null;
  }

  const { metrics } = data;
  const accountBalances = data.accountBalances;
  const activeAccounts = [...(accountBalances?.items ?? [])]
    .filter((account) => !account.archived)
    .sort((left, right) => {
      if (left.name === "Cash") return -1;
      if (right.name === "Cash") return 1;
      return left.name.localeCompare(right.name);
    });
  // The onboarding opening balance is a system entry, not user-logged spending or income.
  const realTransactionCount =
    transactionHistoryQuery.data === undefined
      ? undefined
      : Math.max(
          0,
          transactionHistoryQuery.data.total -
            transactionHistoryQuery.data.items.filter(
              (item) => item.categorySystemKey === OPENING_BALANCE_CATEGORY_SYSTEM_KEY,
            ).length,
        );
  const empty =
    !family &&
    realTransactionCount !== undefined &&
    isDashboardEmpty(data, cashflowTrendQuery.data, realTransactionCount);
  // Totals lead with the workspace currency; other currencies follow as secondary lines.
  const baseCurrency = data.currency;
  const overallBalanceMinor = accountBalances?.balancesByCurrency[baseCurrency] ?? 0;
  const transferFeeInsight = transferFeeInsightQuery.data;
  const previousMetrics = previousSummaryQuery.data?.metrics;
  const incomeMinor = metrics.incomeByCurrency[baseCurrency] ?? 0;
  const expenseMinor = metrics.expenseByCurrency[baseCurrency] ?? 0;
  const previousIncomeMinor = previousMetrics?.incomeByCurrency[baseCurrency] ?? 0;
  const previousExpenseMinor = previousMetrics?.expenseByCurrency[baseCurrency] ?? 0;
  const currentNetMinor = incomeMinor - expenseMinor;
  const previousNetMinor = previousMetrics ? previousIncomeMinor - previousExpenseMinor : 0;
  const incomeChangePercent = calculatePercentageChange(incomeMinor, previousIncomeMinor);
  const expenseChangePercent = calculatePercentageChange(expenseMinor, previousExpenseMinor);
  const netChangePercent = calculatePercentageChange(currentNetMinor, previousNetMinor);
  const trendComparison = `vs ${formatMonth(previousSummaryMonth)}`;
  const overviewItems: OverviewStatItem[] = [
    {
      label: "Income",
      amounts: amountsLeadingWith(metrics.incomeByCurrency, baseCurrency),
      icon: ArrowDownRight,
      tone: "income",
      trend: previousMetrics
        ? {
            percentage: incomeChangePercent,
            comparison: trendComparison,
            state: trendState(incomeChangePercent),
          }
        : undefined,
    },
    {
      label: "Expenses",
      amounts: amountsLeadingWith(metrics.expenseByCurrency, baseCurrency),
      icon: ArrowUpRight,
      tone: "expense",
      trend: previousMetrics
        ? {
            percentage: expenseChangePercent,
            comparison: trendComparison,
            state: trendState(expenseChangePercent, false),
          }
        : undefined,
    },
    {
      label: "Transfer fees (all time)",
      amounts: amountsLeadingWith(transferFeeInsight?.feesByCurrency ?? {}, baseCurrency),
      icon: Receipt,
      tone: "expense",
    },
    {
      label: "Remaining budget",
      amounts: [{ amountMinor: metrics.remainingBudgetMinor, currency: baseCurrency }],
      icon: PiggyBank,
      tone: "plum",
    },
  ];

  // The goal's emphasis only moves one section to the front of the grid.
  const sections = {
    category: (
      <SpendingByCategory
        data={
          categoryUsesSummary
            ? data.spendingByCategory
            : (categorySummaryQuery.data?.spendingByCategory ?? [])
        }
        range={categoryRange}
        month={categoryMonth}
        maxMonth={currentDashboardMonth}
        isLoading={!categoryUsesSummary && categorySummaryQuery.isPending}
        error={categoryUsesSummary ? null : categorySummaryQuery.error}
        onRangeChange={setCategoryRange}
        onMonthChange={setCategoryMonth}
        onRetry={() => void categorySummaryQuery.refetch()}
      />
    ),
    trend: (
      <MonthlyTrend
        data={cashflowTrendQuery.data}
        selectedView={cashflowView}
        onViewChange={setCashflowView}
        isLoading={cashflowTrendQuery.isPending}
        error={cashflowTrendQuery.error}
        onRetry={() => void cashflowTrendQuery.refetch()}
        showUpgrade={billingSummary.data?.plan === "free"}
        onUpgrade={(trigger) => {
          subscribeTriggerRef.current = trigger;
          setIsProCheckoutOpen(true);
        }}
      />
    ),
    plan: family ? null : <GoalsSubscriptionPanel workspace={workspace} />,
    budget: (
      <BudgetProgress
        data={data.budgetProgress}
        month={summaryMonth}
        monthLabel={selectedMonthLabel}
      />
    ),
  };
  const lead =
    goalConfig.emphasis === "budget" || goalConfig.emphasis === "plan" ? goalConfig.emphasis : null;
  const sectionOrder = [lead, "category", "trend", "plan", "budget"].filter(
    (name, index, all) => name !== null && all.indexOf(name) === index,
  ) as (keyof typeof sections)[];
  const transactionHistory = (
    <DashboardTransactionHistory
      page={transactionHistoryQuery.data}
      isPending={transactionHistoryQuery.isPending}
      isFetching={transactionHistoryQuery.isFetching}
      error={transactionHistoryQuery.error}
      onRetry={() => void transactionHistoryQuery.refetch()}
      onPageChange={setHistoryPage}
    />
  );

  return (
    <AppShell>
      <div className="dashboard-page">
        <header className="dashboard-header">
          <div className="dashboard-heading">
            <h1 ref={dashboardHeadingRef} tabIndex={-1}>
              Dashboard
            </h1>
          </div>
          <div className="header-actions dashboard-header-actions">
            <MonthSelector
              className="dashboard-month-picker"
              label="Dashboard month"
              value={summaryMonth}
              max={currentDashboardMonth}
              onChange={(month) => {
                setSearchParams((current) => {
                  const next = new URLSearchParams(current);
                  next.set("month", month);
                  return next;
                });
              }}
            />
            {!family && (
              <Link className="button secondary" to="/app/import?mode=receipt">
                <Receipt size={17} aria-hidden="true" /> Scan receipt
              </Link>
            )}
            <button
              className="button primary"
              type="button"
              onClick={() => setAddTransactionOpen(true)}
            >
              <Plus size={17} aria-hidden="true" /> Add transaction
            </button>
          </div>
        </header>

        {!family && (
          <>
            {!empty && quickStartQuery.data?.dismissed === false && (
              <QuickStartTutorial
                onAddTransaction={() => setAddTransactionOpen(true)}
                onAdjustBalance={() => activeAccounts[0] && setAdjustingAccount(activeAccounts[0])}
                onMigrateSpreadsheet={() => setMigrationWizardOpen(true)}
                onDismiss={() => dismissQuickStart.mutate()}
              />
            )}

            <GoalChecklist
              workspace={workspace}
              goal={goal}
              signals={{
                has_transaction: (realTransactionCount ?? 0) > 0,
                has_budget: data.budgetProgress.some((row) => row.limitMinor > 0),
              }}
              onAction={runGoalAction}
            />

            <PreferenceSuggestions
              workspace={workspace}
              currency={baseCurrency}
              hasBudget={data.budgetProgress.some((row) => row.limitMinor > 0)}
              month={monthStart(currentDashboardMonth)}
              onAction={runGoalAction}
            />

            <MonthlyReportUpsell workspace={workspace} />
          </>
        )}

        {family && familyDetail?.plan === "unpaid" && (
          <JustYouCard familyId={family.id} onPlanPage={false} />
        )}
        <AccountsPanel
          accounts={accountMutations}
          accountBalances={accountBalances}
          activeAccounts={activeAccounts}
          previousMetrics={previousMetrics}
          netChangePercent={netChangePercent}
          trendComparison={trendComparison}
          isPaid={isPaid}
          onAdjustBalance={setAdjustingAccount}
          onShareBalance={family ? undefined : setSharingAccount}
          sharedTo={family ? undefined : sharedTo}
        />

        {family && <SharedBalancesCard family={workspace} />}
        {family && <RemittanceCard family={workspace} month={summaryMonth} />}

        {sharingAccount && (
          <ShareLinkModal
            target={{ kind: "balance", id: sharingAccount.id, label: sharingAccount.name }}
            onClose={() => setSharingAccount(undefined)}
          />
        )}

        {adjustingAccount && (
          <AdjustBalanceModal
            account={adjustingAccount}
            accounts={activeAccounts}
            onSelectAccount={(acc) => setAdjustingAccount(acc as AccountBalanceSummaryItem)}
            onClose={() => setAdjustingAccount(undefined)}
          />
        )}

        {empty ? (
          <section className="workspace-onboarding" aria-labelledby="workspace-onboarding-title">
            <div className="onboarding-copy">
              <p className="eyebrow">First-time setup</p>
              <h2 id="workspace-onboarding-title">Build your real financial picture</h2>
              <p>
                Your workspace starts clean without fictional transactions. Choose how you want to
                begin: tell us what your accounts already hold, migrate existing bank or Excel
                statements in under a minute, or build clean as you go.
              </p>
              <div className="onboarding-actions">
                <GoalCtaButton goal={goal} onAction={runGoalAction} />
                <button
                  type="button"
                  className={goalConfig.cta ? "button secondary" : "button primary"}
                  onClick={() => setMigrationWizardOpen(true)}
                >
                  <FileSpreadsheet size={17} aria-hidden="true" /> Bring your data (Spreadsheet
                  wizard)
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setAddTransactionOpen(true)}
                >
                  <Plus size={17} aria-hidden="true" /> Add transactions manually
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => activeAccounts[0] && setAdjustingAccount(activeAccounts[0])}
                  disabled={activeAccounts.length === 0}
                >
                  <SlidersHorizontal size={17} aria-hidden="true" /> Tell us what you already have
                </button>
              </div>
            </div>
            <div className="onboarding-steps" aria-label="Starting paths">
              <span>1</span>
              <div>
                <strong>Option A: Bring your data</strong>
                <p>
                  Upload Excel sheets or bank CSVs with automated column matching and duplicate
                  checks.
                </p>
              </div>
              <span>2</span>
              <div>
                <strong>Option B: Start fresh</strong>
                <p>Configure your accounts and track spending with voice or manual entries.</p>
              </div>
              <span>3</span>
              <div>
                <strong>Option C: Match your real balances</strong>
                <p>
                  Enter what your Cash, bank, and e-wallet accounts hold today so every number
                  starts from reality.
                </p>
              </div>
            </div>
          </section>
        ) : (
          <>
            {/* Safe to spend sits after Income and Expenses, before the fees and budget. */}
            <OverviewStatBar>
              {overviewItems.slice(0, 2).map((item) => (
                <OverviewStat item={item} key={item.label} />
              ))}
              {/* Safe to spend reads subscriptions, which stay personal for now. */}
              {summaryMonth === currentDashboardMonth && !family && (
                <SafeToSpendCard
                  workspace={workspace}
                  startingBalanceMinor={overallBalanceMinor}
                  remainingBudgetMinor={
                    // No budget rows means no weekly envelope to pace; the card falls back to
                    // the balance rather than reporting a plan the user never set.
                    data.budgetProgress.length > 0 ? metrics.remainingBudgetMinor : undefined
                  }
                />
              )}
              {overviewItems.slice(2).map((item) => (
                <OverviewStat item={item} key={item.label} />
              ))}
            </OverviewStatBar>
            {goalConfig.emphasis === "recent_transactions" && transactionHistory}
            <div className="dashboard-grid">
              {sectionOrder.map((name) => (
                <Fragment key={name}>{sections[name]}</Fragment>
              ))}
            </div>
            <details className="calculation-note">
              <summary>How these numbers are calculated</summary>
              <p>
                Income includes income transactions. Expenses include expense transactions only;
                transfers move money between accounts and do not change your overall balance.
                Remaining budget is that month’s category plan minus recorded expenses in the
                categories that have a limit, and it does not carry over. Safe to spend this week
                takes your remaining monthly budget (or your overall balance when you have no
                budgets for the month), divides it across the days left in the Monday-to-Sunday
                week, and caps it so active bills in your workspace currency renewing in the next 30
                days do not push your projected balance below zero.
              </p>
            </details>
            {goalConfig.emphasis !== "recent_transactions" && transactionHistory}
          </>
        )}
      </div>
      {billingSummary.data && (
        <PlanCheckoutDialog
          open={isProCheckoutOpen}
          workspace={personal}
          plans={personalBillingPlans}
          suggestedPlan={suggestedPersonalPlan(billingSummary.data)}
          unavailable={personalCheckoutUnavailable(billingSummary.data)}
          returnFocus={subscribeTriggerRef.current}
          onClose={closeProCheckout}
        />
      )}
      {addTransactionOpen && (
        <AddTransactionDialog workspace={workspace} onClose={() => setAddTransactionOpen(false)} />
      )}
      <SpreadsheetMigrationWizard
        open={migrationWizardOpen && !family}
        onClose={() => setMigrationWizardOpen(false)}
        onComplete={() => {
          setMigrationWizardOpen(false);
          void refetch();
          void transactionHistoryQuery.refetch();
        }}
      />
    </AppShell>
  );
}
