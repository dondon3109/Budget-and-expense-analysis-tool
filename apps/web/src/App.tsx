import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";

import { AppPageViewed } from "./analytics/AppPageViewed";
import { setAnalyticsAccount } from "./analytics/PostHogAnalytics";
import { PublicOnly, RequireAuth } from "./auth/RouteGuards";
import { useAuth } from "./auth/AuthProvider";
import { FullPageLoadingStatus } from "./components/layout/FullPageLoadingStatus";
import { PrivateAppStartupGate } from "./components/layout/PrivateAppStartupGate";
import { ScrollToTop } from "./components/layout/ScrollToTop";
import { syncVerifiedIdentity } from "./lib/api";
import { userWorkspace } from "./lib/workspace";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ConnectivityStatus } from "./pwa/ConnectivityStatus";
import { RouteTitle } from "./RouteTitle";
const DashboardPage = lazy(async () => {
  const module = await import("./pages/DashboardPage");
  return { default: module.DashboardPage };
});
const OnboardingPage = lazy(async () => {
  const module = await import("./pages/OnboardingPage");
  return { default: module.OnboardingPage };
});
const AssistantPage = lazy(async () => {
  const module = await import("./pages/AssistantPage");
  return { default: module.AssistantPage };
});
const CalendarPage = lazy(async () => {
  const module = await import("./pages/CalendarPage");
  return { default: module.CalendarPage };
});
const TransactionsPage = lazy(async () => {
  const module = await import("./pages/TransactionsPage");
  return { default: module.TransactionsPage };
});
const ImportPage = lazy(async () => {
  const module = await import("./pages/ImportPage");
  return { default: module.ImportPage };
});
const BudgetsPage = lazy(async () => {
  const module = await import("./pages/BudgetsPage");
  return { default: module.BudgetsPage };
});
const BudgetCalculatorPage = lazy(async () => {
  const module = await import("./pages/BudgetCalculatorPage");
  return { default: module.BudgetCalculatorPage };
});
const FamilyPage = lazy(async () => {
  const module = await import("./pages/FamilyPage");
  return { default: module.FamilyPage };
});
const SubscriptionsPage = lazy(async () => {
  const module = await import("./pages/SubscriptionsPage");
  return { default: module.SubscriptionsPage };
});
const FinancialPlanPage = lazy(async () => {
  const module = await import("./pages/FinancialPlanPage");
  return { default: module.FinancialPlanPage };
});
const PetPage = lazy(async () => {
  const module = await import("./pages/PetPage");
  return { default: module.PetPage };
});
const SettingsPage = lazy(async () => {
  const module = await import("./pages/SettingsPage");
  return { default: module.SettingsPage };
});
const AppTutorialsPage = lazy(async () => {
  const module = await import("./pages/tutorials/AppTutorialsPage");
  return { default: module.AppTutorialsPage };
});
const SupportReportsPage = lazy(async () => {
  const module = await import("./pages/SupportReportsPage");
  return { default: module.SupportReportsPage };
});
const AdminOverviewPage = lazy(async () => {
  const module = await import("./pages/AdminOverviewPage");
  return { default: module.AdminOverviewPage };
});
const AdminCustomerReviewsPage = lazy(async () => {
  const module = await import("./pages/AdminCustomerReviewsPage");
  return { default: module.AdminCustomerReviewsPage };
});
const AdminProviderConfigsPage = lazy(async () => {
  const module = await import("./pages/AdminProviderConfigsPage");
  return { default: module.AdminProviderConfigsPage };
});
const LoginPage = lazy(async () => {
  const module = await import("./pages/LoginPage");
  return { default: module.LoginPage };
});
const SignupPage = lazy(async () => {
  const module = await import("./pages/SignupPage");
  return { default: module.SignupPage };
});
const ForgotPasswordPage = lazy(async () => {
  const module = await import("./pages/ForgotPasswordPage");
  return { default: module.ForgotPasswordPage };
});
const UpdatePasswordPage = lazy(async () => {
  const module = await import("./pages/UpdatePasswordPage");
  return { default: module.UpdatePasswordPage };
});
const AuthCallbackPage = lazy(async () => {
  const module = await import("./pages/AuthCallbackPage");
  return { default: module.AuthCallbackPage };
});
const ThankYouPage = lazy(async () => {
  const module = await import("./pages/ThankYouPage");
  return { default: module.ThankYouPage };
});
const SharedBudgetPage = lazy(async () => {
  const module = await import("./pages/shared/SharedBudgetPage");
  return { default: module.SharedBudgetPage };
});
const MonthlyReportUnsubscribePage = lazy(async () => {
  const module = await import("./pages/MonthlyReportUnsubscribePage");
  return { default: module.MonthlyReportUnsubscribePage };
});
export function RootRoute() {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const hashParams = new URLSearchParams(location.hash.replace(/^#/, ""));
  const hasAuthError =
    searchParams.has("error") ||
    searchParams.has("error_code") ||
    hashParams.has("error") ||
    hashParams.has("error_code");

  if (hasAuthError) {
    return <Navigate to="/auth/callback?next=%2Fupdate-password" replace />;
  }

  const code = searchParams.get("code")?.trim();
  if (code) {
    const callbackParams = new URLSearchParams({ code });
    return <Navigate to={`/auth/callback?${callbackParams.toString()}`} replace />;
  }

  // The public site lives on its own origin; the app root is the workspace, which signs in first.
  return <Navigate to="/app" replace />;
}

function Private({ children }: { children: React.ReactNode }) {
  return <RequireAuth>{children}</RequireAuth>;
}

function SignedOutOnly({ children }: { children: React.ReactNode }) {
  return <PublicOnly>{children}</PublicOnly>;
}

function VerifiedIdentitySync() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    void syncVerifiedIdentity(userWorkspace(user)).catch(() => {
      // The next signed-in request can retry identity synchronization. A failure must not log out a user.
    });
  }, [user]);

  return null;
}

/** Attributes analytics to the signed-in account; consent still gates what is sent. */
function AnalyticsIdentitySync() {
  const { user } = useAuth();
  const userId = user?.id;
  const email = user?.email;

  useEffect(() => {
    setAnalyticsAccount(userId ? { id: userId, email } : null);
  }, [userId, email]);

  return null;
}

export function App() {
  return (
    <>
      <ScrollToTop />
      <RouteTitle />
      <AppPageViewed />
      <ConnectivityStatus />
      <VerifiedIdentitySync />
      <AnalyticsIdentitySync />
      <Suspense
        fallback={
          <FullPageLoadingStatus
            title="Loading Zoption"
            description="Bringing your workspace into view."
            phase="workspace"
            progress={1}
          />
        }
      >
        <Routes>
          <Route path="/" element={<RootRoute />} />
          <Route
            path="/login"
            element={
              <SignedOutOnly>
                <LoginPage />
              </SignedOutOnly>
            }
          />
          <Route
            path="/signup"
            element={
              <SignedOutOnly>
                <SignupPage />
              </SignedOutOnly>
            }
          />
          <Route
            path="/forgot-password"
            element={
              <SignedOutOnly>
                <ForgotPasswordPage />
              </SignedOutOnly>
            }
          />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/thank-you" element={<ThankYouPage />} />
          <Route path="/shared/budget/:token" element={<SharedBudgetPage />} />
          <Route
            path="/email/monthly-report/unsubscribe"
            element={<MonthlyReportUnsubscribePage />}
          />
          <Route
            path="/update-password"
            element={
              <Private>
                <UpdatePasswordPage />
              </Private>
            }
          />
          <Route
            path="/onboarding"
            element={
              <Private>
                <OnboardingPage />
              </Private>
            }
          />
          <Route path="/app" element={<PrivateAppStartupGate />}>
            <Route index element={<DashboardPage />} />
            <Route path="assistant" element={<AssistantPage />} />
            <Route path="accounts" element={<Navigate to="/app" replace />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="transactions" element={<TransactionsPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="budgets" element={<BudgetsPage />} />
            <Route path="budgets/50-30-20" element={<BudgetCalculatorPage />} />
            <Route path="family" element={<FamilyPage />} />
            <Route path="subscriptions" element={<SubscriptionsPage />} />
            <Route path="plan" element={<FinancialPlanPage />} />
            <Route path="pet" element={<PetPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="tutorials" element={<AppTutorialsPage />} />
            <Route path="support/reports" element={<SupportReportsPage />} />
            <Route path="admin" element={<AdminOverviewPage />} />
            <Route path="admin/reviews" element={<AdminCustomerReviewsPage />} />
            <Route path="admin/provider-configs" element={<AdminProviderConfigsPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </>
  );
}
