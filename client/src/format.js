// Display helpers. Money is always stored as kobo; dates are shown in Lagos time.
const TZ = "Africa/Lagos";

export function naira(kobo, { compact = false } = {}) {
  const value = (kobo || 0) / 100;
  if (compact && Math.abs(value) >= 1000) {
    return "₦" + new Intl.NumberFormat("en-NG", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  }
  return "₦" + value.toLocaleString("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function shortDate(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-NG", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

// "2026-12-25" (a calendar date, no time) -> "Dec 25, 2026"
export function calendarDate(yyyyMmDd) {
  if (!yyyyMmDd) return null;
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

export function greeting(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(now));
  if (hour < 12) return "Good Morning";
  if (hour < 17) return "Good Afternoon";
  return "Good Evening";
}

export function longToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-NG", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now);
}

export function maskAccount(number) {
  return number ? "*****" + String(number).slice(-4) : "";
}

const TYPE_LABELS = {
  salary_in: "Salary received",
  wallet_allocation: "Wallet allocation",
  beneficiary_transfer: "Beneficiary transfer",
  wallet_to_salary: "Wallet to salary",
  reversal: "Reversal",
};
export const typeLabel = (type) => TYPE_LABELS[type] || type;
