// Transactional emails (PRD FR-24).
//
// How it works, in one sentence: every in-app notification is also an "outbox" row, and a small
// worker (every 15 seconds) emails the kinds listed below, then marks each row so it is never sent twice.
//
// - Emails are sent AFTER the money step has been saved, and never change it: if an email fails,
//   the salary, split or transfer is still correct (PRD: preferences never change financial results).
// - "service" emails always go (verification result, failed transfer).
//   "optional" emails follow the user's "Email updates" switch in Profile & Settings.
// - Welcome and email-verification codes are sent by Supabase Auth (through Brevo), not from here.
const pool = require("../db/pool");
const brevo = require("../adapters/brevo");

const naira = (kobo) => "₦" + (Number(kobo) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 });
const lagosDate = (d) => new Intl.DateTimeFormat("en-NG", {
  timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
}).format(new Date(d));
const mask = (accountNumber) => (accountNumber ? `•••• ${String(accountNumber).slice(-4)}` : "");
const APP_URL = () => process.env.CLIENT_URL || "https://paysplit-for-talent-nation.vercel.app";

// Which notifications become emails, and whether the user can turn them off
const EMAILS = {
  "kyc.approved": { kind: "service", subject: "Your identity is verified" },
  "kyc.rejected": { kind: "service", subject: "Identity verification unsuccessful" },
  "kyc.review_rejected": { kind: "service", subject: "Identity verification unsuccessful" },
  "salary.received": { kind: "optional", subject: "Salary received" },
  "transfer.success": { kind: "optional", subject: "Receipt: money sent" },
  "transfer.failed": { kind: "service", subject: "A transfer failed and your money was returned" },
  "summary.monthly": { kind: "optional", subject: null },   // subject = the notification title
};

// Escape text before putting it in HTML
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// One simple, readable email layout. rows = [[label, value], ...] for receipts and summaries.
function layout({ name, title, body, rows = [], kind }) {
  const table = rows.length
    ? `<table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px">${rows.map(([k, v]) =>
      `<tr><td style="padding:8px 0;color:#64748b;border-bottom:1px solid #e2e8f0">${esc(k)}</td>
           <td style="padding:8px 0;text-align:right;border-bottom:1px solid #e2e8f0"><strong>${esc(v)}</strong></td></tr>`).join("")}</table>`
    : "";
  const footer = kind === "optional"
    ? "You get this email because email updates are on. You can turn them off in Profile &amp; Settings."
    : "This is a service message about your PaySplit account.";
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#0f172a">
  <p style="font-size:20px;font-weight:bold;color:#0b9cf5;margin:24px 0 8px">PaySplit</p>
  <h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
  <p style="font-size:15px;line-height:1.5">Hi ${esc(name)},</p>
  <p style="font-size:15px;line-height:1.5">${esc(body)}</p>
  ${table}
  <p><a href="${APP_URL()}/dashboard" style="display:inline-block;background:#0b9cf5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open PaySplit</a></p>
  <p style="font-size:12px;color:#94a3b8;margin-top:24px">${footer}</p>
</div>`;
  const text = [`${title}`, "", `Hi ${name},`, body, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", `Open PaySplit: ${APP_URL()}/dashboard`].join("\n");
  return { html, text };
}

// Build the email for one notification row (with the user's name and email joined in)
async function buildEmail(n, db = pool) {
  const spec = EMAILS[n.type];
  if (!spec) return null;
  let rows = [];

  // A receipt for a successful transfer (PRD FR-23/FR-24): reference, amount, date, source, destination, status
  if (n.type === "transfer.success" && n.related_id) {
    const t = (await db.query(
      `SELECT t.id, t.amount_kobo, t.updated_at, t.provider_reference, t.source, w.name AS wallet_name,
              b.name AS beneficiary_name, b.bank_name, b.account_number
       FROM transfers t JOIN beneficiaries b ON b.id = t.beneficiary_id LEFT JOIN wallets w ON w.id = t.wallet_id
       WHERE t.id = $1`,
      [n.related_id]
    )).rows[0];
    if (t) {
      rows = [
        ["Reference", t.provider_reference || t.id],
        ["Amount", naira(t.amount_kobo)],
        ["Date", lagosDate(t.updated_at)],
        ["From", t.source === "wallet" ? `${t.wallet_name} wallet` : "Salary split"],
        ["To", `${t.beneficiary_name} · ${t.bank_name} ${mask(t.account_number)}`],
        ["Status", "Successful"],
      ];
    }
  }
  return {
    to: n.email,
    toName: n.first_name,
    subject: spec.subject || n.title,
    ...layout({ name: n.first_name || "there", title: n.title, body: n.body, rows, kind: spec.kind }),
  };
}

// The worker: email whatever is waiting. FOR UPDATE SKIP LOCKED means two workers can never send the same row.
async function processEmailOutbox() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const waiting = (await client.query(
      `SELECT n.*, p.email, p.first_name, p.notify_email
       FROM notifications n JOIN profiles p ON p.id = n.user_id
       WHERE n.email_status IS NULL
       ORDER BY n.created_at
       LIMIT 20
       FOR UPDATE OF n SKIP LOCKED`
    )).rows;

    for (const n of waiting) {
      let status;
      const spec = EMAILS[n.type];
      if (!spec) status = "not_needed";
      else if (spec.kind === "optional" && n.notify_email === false) status = "skipped";
      else if (!brevo.isConfigured()) status = "not_configured";
      else {
        try {
          await brevo.sendEmail(await buildEmail(n, client));
          status = "sent";
        } catch (err) {
          console.error(`Email for notification ${n.id} failed:`, err.message);
          status = "failed";
        }
      }
      await client.query("UPDATE notifications SET email_status = $2 WHERE id = $1", [n.id, status]);
    }
    await client.query("COMMIT");
    return waiting.length;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Start the worker when the server starts (index.js). unref() lets tests and scripts exit normally.
function startEmailWorker(everyMs = 15000) {
  const timer = setInterval(() => {
    processEmailOutbox().catch((err) => console.error("Email worker:", err.message));
  }, everyMs);
  timer.unref();
  return timer;
}

// ---- Monthly split summary (PRD FR-24) ----
// For one month ('2026-11', Lagos time): every user who received salary that month gets ONE summary
// (in-app and by email). Running it twice is safe: monthly_summaries remembers who already got it.
async function sendMonthlySummaries(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("month must look like 2026-11");
  const label = new Intl.DateTimeFormat("en-NG", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${month}-01T00:00:00Z`));

  const totals = (await pool.query(
    `SELECT sp.user_id,
            SUM(sp.amount_kobo) AS salary,
            COUNT(*) AS payments,
            COALESCE(SUM(e.total_allocated_kobo), 0) AS allocated,
            COUNT(e.id) AS splits
     FROM salary_payments sp
     LEFT JOIN split_executions e ON e.salary_payment_id = sp.id
     WHERE sp.status = 'confirmed'
       AND to_char(sp.received_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM') = $1
     GROUP BY sp.user_id`,
    [month]
  )).rows;

  let sent = 0;
  for (const t of totals) {
    const first = (await pool.query(
      "INSERT INTO monthly_summaries (user_id, month) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING user_id",
      [t.user_id, month]
    )).rows[0];
    if (!first) continue;   // already sent for this month
    const kept = Number(t.salary) - Number(t.allocated);
    await pool.query(
      "INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'summary.monthly', $2, $3)",
      [t.user_id, `Your ${label} split summary`,
        `In ${label} you received ${naira(t.salary)} in salary (${t.payments} payment${Number(t.payments) === 1 ? "" : "s"}). ` +
        `${naira(t.allocated)} was split by your rules across ${t.splits} split${Number(t.splits) === 1 ? "" : "s"}, ` +
        `and ${naira(kept)} stayed in your salary account.`]
    );
    sent += 1;
  }
  return { month, users: totals.length, sent };
}

// The month before today, in Lagos time: '2026-11' when run in December 2026
function lastMonth(now = new Date()) {
  const lagos = new Date(now.toLocaleString("en-US", { timeZone: "Africa/Lagos" }));
  const d = new Date(Date.UTC(lagos.getFullYear(), lagos.getMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

module.exports = { EMAILS, layout, buildEmail, processEmailOutbox, startEmailWorker, sendMonthlySummaries, lastMonth };
