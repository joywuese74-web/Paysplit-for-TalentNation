const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { requireAuth } = require("../middleware/auth");
const { nextExpectedDate } = require("../core/dates");

const router = express.Router();
router.use(requireAuth);

// Everything the app needs to know about me, including my salary account and onboarding progress.
async function toMe(u) {
  const account = (await pool.query(
    "SELECT account_number, account_name, bank_name, status FROM salary_accounts WHERE user_id = $1", [u.id]
  )).rows[0];
  const counts = (await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM wallets WHERE user_id = $1 AND archived_at IS NULL) AS wallets,
       (SELECT COUNT(*) FROM beneficiaries WHERE user_id = $1 AND archived_at IS NULL) AS beneficiaries,
       (SELECT COUNT(*) FROM split_rules WHERE user_id = $1 AND status = 'active' AND deleted_at IS NULL) AS active_rules`,
    [u.id]
  )).rows[0];

  // Onboarding = 3 steps (Figma "Complete your account setup"):
  //   1. sign up (always done once you're here)   2. KYC approved
  //   3. setup checklist: salary day set + a wallet + an active rule (a beneficiary is optional)
  const checklist = {
    income: Boolean(u.expected_salary_day),
    wallet: Number(counts.wallets) > 0,
    beneficiary: Number(counts.beneficiaries) > 0,
    rule: Number(counts.active_rules) > 0,
  };
  const steps = {
    signup: "done",
    kyc: u.kyc_status === "approved" ? "done" : u.kyc_status === "in_review" ? "in_review" : "todo",
    checklist: checklist.income && checklist.wallet && checklist.rule ? "done" : "todo",
  };
  const doneCount = Object.values(steps).filter((s) => s === "done").length;

  return {
    id: u.id,
    firstName: u.first_name,
    lastName: u.last_name,
    email: u.email,
    phone: u.phone,
    country: u.country,
    role: u.role,
    kycStatus: u.kyc_status,
    memberSince: u.created_at,
    expectedSalaryDay: u.expected_salary_day,
    employer: u.employer,
    monthlySalaryKobo: u.monthly_salary_kobo === null || u.monthly_salary_kobo === undefined ? null : Number(u.monthly_salary_kobo),
    nextExpectedSalaryDate: nextExpectedDate(u.expected_salary_day),
    salaryAccount: account
      ? { accountNumber: account.account_number, accountName: account.account_name, bankName: account.bank_name, status: account.status }
      : null,
    onboarding: { steps, checklist, percent: Math.round((doneCount * 100) / 3), complete: doneCount === 3 },
  };
}

// GET /api/me: "who am I?"
router.get("/", async (req, res) => res.json(await toMe(req.user)));

// Nigerian mobile numbers: 080..., 081..., 070..., 090..., 091... (11 digits) or +234 followed by 10 digits
const NIGERIAN_PHONE = /^(\+234|0)[789][01]\d{8}$/;

const profileSchema = z.object({
  country: z.string().trim().length(2, "Use a 2-letter country code, e.g. NG").toUpperCase(),
  phone: z.string().trim().min(7, "Enter a valid phone number"),
  expectedSalaryDay: z.number().int().min(1, "Day must be 1 to 31").max(31, "Day must be 1 to 31").nullable().optional(),
}).refine((p) => p.country !== "NG" || NIGERIAN_PHONE.test(p.phone), {
  message: "Enter a valid Nigerian phone number (e.g. 08012345678 or +2348012345678)",
  path: ["phone"],
});

// PUT /api/me/profile: country, phone and expected salary day (PRD FR-03, FR-08)
router.put("/profile", async (req, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues.map((i) => i.message) });
  const p = parsed.data;

  const updated = await pool.query(
    `UPDATE profiles SET country = $2, phone = $3, expected_salary_day = $4
     WHERE id = $1 RETURNING *`,
    [req.user.id, p.country, p.phone, p.expectedSalaryDay ?? null]
  );
  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'profile.update', 'profile', $1)",
    [req.user.id]
  );
  res.json(await toMe(updated.rows[0]));
});

// PUT /api/me/income: Setup Checklist step 1 (employer, monthly salary, payday)
// The monthly salary is only a planning figure; splits always use the confirmed payment.
const incomeSchema = z.object({
  employer: z.string().trim().min(1, "Employer name is required").max(100),
  monthlySalaryKobo: z.number().int("Salary must be whole kobo").positive("Monthly salary must be more than 0"),
  expectedSalaryDay: z.number().int().min(1, "Payday must be 1 to 31").max(31, "Payday must be 1 to 31"),
});

router.put("/income", async (req, res) => {
  const parsed = incomeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues.map((i) => i.message) });
  const p = parsed.data;

  const updated = await pool.query(
    `UPDATE profiles SET employer = $2, monthly_salary_kobo = $3, expected_salary_day = $4
     WHERE id = $1 RETURNING *`,
    [req.user.id, p.employer, p.monthlySalaryKobo, p.expectedSalaryDay]
  );
  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'profile.income', 'profile', $1)",
    [req.user.id]
  );
  res.json(await toMe(updated.rows[0]));
});

module.exports = router;