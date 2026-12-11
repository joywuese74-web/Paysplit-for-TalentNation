const supabase = require("../db/supabase");
const pool = require("../db/pool");

// GUARD 1: must be logged in.
// Checks the token, then attaches the user's profile to req.user for the next step.
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ errors: ["Please log in."] });
  }

  // Ask Supabase whether this token is genuine and not expired
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return res.status(401).json({ errors: ["Your session is invalid or has expired. Please log in again."] });
  }

  // Load their PaySplit profile
  const result = await pool.query("SELECT * FROM profiles WHERE id = $1", [data.user.id]);
  if (result.rows.length === 0) {
    return res.status(401).json({ errors: ["Profile not found."] });
  }

  req.user = result.rows[0];   // the door's code can now use req.user
  next();                      // let them through
}

// GUARD 2: must have approved KYC (for anything that moves money).
// Always use AFTER requireAuth.
function requireKyc(req, res, next) {
  if (req.user.kyc_status !== "approved") {
    return res.status(403).json({
      errors: ["Complete identity verification (KYC) to use this feature."],
      kycStatus: req.user.kyc_status,
    });
  }
  next();
}

// GUARD 3: admins only (test tools, KYC reviews). Always use AFTER requireAuth.
function requireAdmin(req, res, next) {
  if (req.user.role !== "admin") {
    return res.status(403).json({ errors: ["Only PaySplit admins can do this."] });
  }
  next();
}

module.exports = { requireAuth, requireKyc, requireAdmin };