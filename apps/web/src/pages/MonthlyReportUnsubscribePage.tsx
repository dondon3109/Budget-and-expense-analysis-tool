import { monthlyReportUnsubscribeTokenSchema } from "@zoption/shared";
import { useMutation } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";

import { LegalFooter } from "../components/legal/LegalFooter";
import { PublicHeader } from "../components/navigation/PublicHeader";
import { unsubscribeMonthlyReport } from "../lib/api";
import "./NotFoundPage.css";

/**
 * The "Stop these emails" link in a monthly report. The token rides in the URL fragment, so it
 * never reaches a server log. Turning the email off takes a press, not just a visit, so a mail
 * scanner that opens links cannot do it.
 */
export function MonthlyReportUnsubscribePage() {
  const { hash } = useLocation();
  const token = monthlyReportUnsubscribeTokenSchema.safeParse(hash.replace(/^#/u, ""));
  const unsubscribe = useMutation({ mutationFn: unsubscribeMonthlyReport });

  return (
    <div className="not-found-page">
      <PublicHeader />
      <main className="not-found-main" id="main-content" tabIndex={-1}>
        <div className="not-found-card">
          <p className="eyebrow">Monthly report</p>
          {!token.success ? (
            <>
              <h1>This link is not complete.</h1>
              <p className="not-found-lead">
                Open the link from your latest monthly report email again, or turn the report off in
                Account Settings.
              </p>
            </>
          ) : unsubscribe.isSuccess ? (
            <>
              <h1>You won&apos;t get these emails.</h1>
              <p className="not-found-lead" role="status">
                Monthly report emails are off. You can turn them back on any time in Account
                Settings.
              </p>
            </>
          ) : (
            <>
              <h1>Stop monthly report emails?</h1>
              <p className="not-found-lead">
                You will stop getting the summary of your spending at the start of each month.
              </p>
              {unsubscribe.isError && (
                <p className="form-error" role="alert">
                  The email could not be turned off. Try again.
                </p>
              )}
              <div className="not-found-actions">
                <button
                  type="button"
                  className="button primary"
                  disabled={unsubscribe.isPending}
                  onClick={() => unsubscribe.mutate(token.data)}
                >
                  {unsubscribe.isPending ? "Turning off…" : "Stop these emails"}
                </button>
              </div>
            </>
          )}
          <div className="not-found-actions">
            <Link className="button secondary" to="/app/settings#monthly-report">
              Open Account Settings
            </Link>
          </div>
        </div>
      </main>
      <LegalFooter />
    </div>
  );
}
