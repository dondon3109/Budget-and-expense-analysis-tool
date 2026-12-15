import { Mail, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import type { AuthenticatedWorkspace } from "../../lib/workspace";
import { useMonthlyReportSettings } from "../../queries/settings";
import "./MonthlyReportUpsell.css";

function dismissKey(workspaceKey: string): string {
  return `zoption:monthly-report-upsell-dismissed:${workspaceKey}`;
}

function isDismissedInStorage(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/**
 * Tells a Free workspace that the monthly report email comes with Budget and Pro. Hidden for paid
 * plans, until the setting loads, and for good once closed.
 */
export function MonthlyReportUpsell({ workspace }: { workspace: AuthenticatedWorkspace }) {
  const key = dismissKey(workspace.key);
  const [closed, setClosed] = useState(() => isDismissedInStorage(key));
  const settingsQuery = useMonthlyReportSettings(workspace, { enabled: !closed });
  if (closed || settingsQuery.data?.paidPlan !== false) return null;

  function dismiss() {
    setClosed(true);
    try {
      localStorage.setItem(key, "1");
    } catch {
      // Storage unavailable: the notice comes back on the next visit.
    }
  }

  return (
    <section className="monthly-report-upsell" aria-labelledby="monthly-report-upsell-title">
      <span className="monthly-report-upsell-icon" aria-hidden="true">
        <Mail size={18} />
      </span>
      <div className="monthly-report-upsell-copy">
        <h2 id="monthly-report-upsell-title">Get a spending report every month</h2>
        <p>
          Zoption Budget and Pro email you last month&apos;s totals, top categories, and a short
          AI-written read in the first days of each month. On Free you get one sample a year.
        </p>
        <Link to="/app/settings#plan-and-billing">See plans</Link>
      </div>
      <button
        className="icon-button"
        type="button"
        aria-label="Dismiss monthly report notice"
        onClick={dismiss}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </section>
  );
}
