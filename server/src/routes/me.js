const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { requireAuth } = require("../middleware/auth");
const { nextExpectedDate } = require("../core/dates");

const router = express.Router();
router.use(requireAuth);

function toMe(u) {
  return {
    id: u.id,
    firstName: u.first_name,
    lastName: u.last_name,
    email: u.email,
    phone: u.phone,
    country: u.country,
    role: u.role,
    kycStatus: u.kyc_status,
    expectedSalaryDay: u.expected_salary_day,
    nextExpectedSalaryDate: nextExpectedDate(u.expected_salary_day),
  };
}

// GET /api/me: "who am I?"
router.get("/", (req, res) => res.json(toMe(req.user)));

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
  res.json(toMe(updated.rows[0]));
});

module.exports = router;