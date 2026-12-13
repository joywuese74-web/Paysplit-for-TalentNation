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
    avatarUrl: u.avatar || null,   // profile photo, or null = show initials
    email: u.email,
    phone: u.phone,
    country: u.country,
    role: u.role,
    kycStatus: u.kyc_status,
    kycMethod: u.kyc_method,
    // A short, friendly account ID for the profile card (not secret, not used for login)
    accountId: `PS-${u.id.slice(0, 8).toUpperCase()}`,
    notifyInApp: u.notify_in_app !== false,
    notifyEmail: u.notify_email !== false,
    passwordChangedAt: u.password_changed_at || null,
    memberSince: u.created_at,
    expectedSalaryDay: u.expected_salary_day,
    employer: u.employer,
    monthlySalaryKobo: u.monthly_salary_kobo === null || u.monthly_salary_kobo === undefined ? null : Number(u.monthly_salary_kobo),
    nextExpectedSalaryDate: nextExpectedDate(u.expected_salary_day),
    salaryAccount: account
      ? { accountNumber: account.account_number, accountName: account.account_name, bankName: account.bank_name, status: account.status }
      : null,
    onboarding: { steps, checklist, percent: Math.ceil((doneCount * 100) / 3), complete: doneCount === 3 },   // 34%, 67%, 100% (Figma)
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

// PUT /api/me/details: Profile & Settings "Personal details"
// Names can change only BEFORE identity verification; after that they must match the BVN/NIN record.
const detailsSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(60),
  lastName: z.string().trim().min(1, "Last name is required").max(60),
  phone: z.string().trim().regex(NIGERIAN_PHONE, "Enter a valid Nigerian phone number (e.g. 08012345678 or +2348012345678)"),
});

router.put("/details", async (req, res) => {
  const parsed = detailsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues.map((i) => i.message) });
  const p = parsed.data;

  const namesChanged = p.firstName !== req.user.first_name || p.lastName !== req.user.last_name;
  if (namesChanged && req.user.kyc_status === "approved") {
    return res.status(400).json({ errors: ["Your name is locked because it was verified with your ID."] });
  }

  const updated = await pool.query(
    "UPDATE profiles SET first_name = $2, last_name = $3, phone = $4 WHERE id = $1 RETURNING *",
    [req.user.id, p.firstName, p.lastName, p.phone]
  );
  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'profile.details', 'profile', $1)",
    [req.user.id]
  );
  res.json(await toMe(updated.rows[0]));
});

// PUT /api/me/avatar { image }: set my profile photo.
// The browser has already made it a small square JPEG/PNG/WebP; we only accept a real image
// data URL and nothing bigger than ~150 KB, so nobody can store huge files or other content.
const avatarSchema = z.object({
  image: z.string()
    .max(200_000, "That photo is too big. Please choose a smaller one.")
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/, "Please choose a JPG, PNG or WebP image."),
});

router.put("/avatar", async (req, res) => {
  const parsed = avatarSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues.map((i) => i.message) });
  const updated = await pool.query("UPDATE profiles SET avatar = $2 WHERE id = $1 RETURNING *", [req.user.id, parsed.data.image]);
  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'profile.photo_changed', 'profile', $1)",
    [req.user.id]
  );
  res.json(await toMe(updated.rows[0]));
});

// DELETE /api/me/avatar: remove my profile photo (back to initials)
router.delete("/avatar", async (req, res) => {
  const updated = await pool.query("UPDATE profiles SET avatar = NULL WHERE id = $1 RETURNING *", [req.user.id]);
  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'profile.photo_removed', 'profile', $1)",
    [req.user.id]
  );
  res.json(await toMe(updated.rows[0]));
});

// PUT /api/me/notifications { inApp?, email? }: turn in-app alerts and/or optional emails on or off.
// Service emails (verification result, failed transfer) and security codes are always sent.
router.put("/notifications", async (req, res) => {
  const parsed = z.object({ inApp: z.boolean().optional(), email: z.boolean().optional() })
    .refine((p) => p.inApp !== undefined || p.email !== undefined, { message: "Send inApp and/or email" })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: ["inApp and email must be true or false"] });
  const { inApp = null, email = null } = parsed.data;
  const updated = await pool.query(
    `UPDATE profiles SET notify_in_app = COALESCE($2, notify_in_app), notify_email = COALESCE($3, notify_email)
     WHERE id = $1 RETURNING *`,
    [req.user.id, inApp, email]
  );
  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'profile.notifications', 'profile', $1, $2)",
    [req.user.id, { inApp, email }]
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