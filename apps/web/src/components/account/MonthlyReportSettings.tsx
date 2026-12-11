import { Link } from "react-router-dom";

import type { AuthenticatedWorkspace } from "../../lib/workspace";
import { useMonthlyReportSettings, useUpdateMonthlyReportSettings } from "../../queries/settings";
import "./SoundAndMotionSettings.css";

/**
 * The opt-in for last month's report by email, sent in the first days of each month. Budget and
 * Pro get the switch; Free is told the report comes with them and gets one sample a year.
 */
export function MonthlyReportSettings({ workspace }: { workspace: AuthenticatedWorkspace }) {
  const settingsQuery = useMonthlyReportSettings(workspace);
  const updateSettings = useUpdateMonthlyReportSettings(workspace);
  const enabled = updateSettings.isPending
    ? updateSettings.variables.enabled
    : (settingsQuery.data?.enabled ?? false);

  return (
    <section
      id="monthly-report"
      className="settings-section"
      aria-labelledby="monthly-report-title"
      tabIndex={-1}
    >
      <div className="settings-section-heading">
        <div>
          <h2 id="monthly-report-title">Monthly report</h2>
          <p>A summary of last month&apos;s spending, sent to your account email.</p>
        </div>
        <span>Email</span>
      </div>

      {settingsQuery.isError ? (
        <p className="form-error" role="alert">
          Your monthly report setting could not be loaded. Refresh the page to try again.
        </p>
      ) : settingsQuery.data?.paidPlan === false ? (
        <div className="settings-switch-row">
          <div>
            <strong>Get your spending report every month</strong>
            <p>
              Monthly report emails come with Zoption Budget and Pro: your totals, top categories,
              and a short AI-written read of the month. On the Free plan you get one sample report a
              year. <Link to="/app/settings#plan-and-billing">See plans</Link>
            </p>
          </div>
        </div>
      ) : (
        <div className="settings-switch-row">
          <div>
            <strong>Email me a monthly spending report</strong>
            <p>
              Arrives in the first days of each month with your totals, top categories, and a short
              AI-written read of the month. The AI sees only totals, never your notes or
              descriptions, and uses one AI request from your monthly allowance.
            </p>
          </div>
          <label className="settings-switch">
            <span className="sr-only">Email me a monthly spending report</span>
            <input
              type="checkbox"
              role="switch"
              checked={enabled}
              disabled={settingsQuery.isPending || updateSettings.isPending}
              onChange={(event) => updateSettings.mutate({ enabled: event.target.checked })}
            />
            <span aria-hidden="true" />
          </label>
        </div>
      )}
      {updateSettings.isError && (
        <p className="form-error" role="alert">
          The setting could not be saved. Try again.
        </p>
      )}
    </section>
  );
}
