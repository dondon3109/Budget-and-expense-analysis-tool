// Reports cover calendar months in Asia/Manila, the zone the AI pool, budgets, and trial emails
// already use. No per-person time zone is stored.

const REPORT_TIME_ZONE = "Asia/Manila";
/** Reports go out on these days of the new month, so a run that misses one day catches up. */
const REPORT_WINDOW_LAST_DAY = 3;
/** And not before this local hour, so the email arrives in the morning, not at midnight. */
const REPORT_WINDOW_FIRST_HOUR = 8;

export interface ReportPeriod {
  /** The reported month, `YYYY-MM`. */
  month: string;
  /** First and last date of the reported month, `YYYY-MM-DD`. */
  from: string;
  to: string;
  /** First and last date of the month before it, for the month-over-month change. */
  previousFrom: string;
  previousTo: string;
  /** "November 2026". */
  label: string;
  previousLabel: string;
}

function manilaParts(now: Date): { year: number; month: number; day: number; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day"), hour: value("hour") };
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

const labelFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** The calendar month before the one `now` falls in, in Manila. */
export function previousReportPeriod(now: Date): ReportPeriod {
  const { year, month } = manilaParts(now);
  // Date.UTC normalizes month 0 and -1 into the previous year.
  const start = new Date(Date.UTC(year, month - 2, 1));
  const end = new Date(Date.UTC(year, month - 1, 0));
  const previousStart = new Date(Date.UTC(year, month - 3, 1));
  const previousEnd = new Date(Date.UTC(year, month - 2, 0));
  return {
    month: isoDate(start).slice(0, 7),
    from: isoDate(start),
    to: isoDate(end),
    previousFrom: isoDate(previousStart),
    previousTo: isoDate(previousEnd),
    label: labelFormatter.format(start),
    previousLabel: labelFormatter.format(previousStart),
  };
}

/** True during the first days of a Manila month, from the morning on. */
export function isReportWindow(now: Date): boolean {
  const { day, hour } = manilaParts(now);
  return day <= REPORT_WINDOW_LAST_DAY && hour >= REPORT_WINDOW_FIRST_HOUR;
}
