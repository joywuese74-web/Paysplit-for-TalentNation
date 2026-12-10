const express = require("express");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

// GET /api/me: "who am I?" (protected by the guard)
router.get("/", requireAuth, (req, res) => {
  const u = req.user;
  res.json({
    id: u.id,
    firstName: u.first_name,
    lastName: u.last_name,
    email: u.email,
    phone: u.phone,
    country: u.country,
    role: u.role,
    kycStatus: u.kyc_status,
    expectedSalaryDay: u.expected_salary_day,
  });
});

module.exports = router;