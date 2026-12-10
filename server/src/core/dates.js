// Date helpers that work in NIGERIA time (Africa/Lagos), whatever the server's clock zone is.
// The Scope grades "timezone-aware scheduling".

const TIMEZONE = "Africa/Lagos";

// Today's date in Lagos, as numbers: { y: 2026, m: 12, d: 10 }
function lagosToday(now = new Date()) {
  const text = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);                               // "2026-12-10"
  const [y, m, d] = text.split("-").map(Number);
  return { y, m, d };
}

// How many days month m (1-12) has in year y
function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// The next date the salary is EXPECTED (an estimate only; it never triggers a split).
// If the chosen day doesn't exist in a month (e.g. 31 in February), use the month's last day.
function nextExpectedDate(day, now = new Date()) {
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const today = lagosToday(now);

  let y = today.y;
  let m = today.m;
  let d = Math.min(day, daysInMonth(y, m));

  if (d < today.d) {             // already passed this month, so next month
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    d = Math.min(day, daysInMonth(y, m));
  }
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

module.exports = { TIMEZONE, lagosToday, nextExpectedDate };