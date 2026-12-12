const express = require("express");
const { z } = require("zod");
const rateLimit = require("express-rate-limit");
const supabase = require("../db/supabase");
const pool = require("../db/pool");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

// ---- Rate limit: max 10 tries per 15 minutes per visitor (stops password and code guessing)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { errors: ["Too many attempts. Please wait 15 minutes and try again."] },
});
router.use(authLimiter);

const email = z.string().trim().toLowerCase().email("Enter a valid email address");

// The same password rules for sign-up and for a reset
const newPassword = z.string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/[0-9]/, "Password must contain a number");

const signupSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required"),
  lastName: z.string().trim().min(1, "Last name is required"),
  email,
  password: newPassword,
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

const loginSchema = z.object({ email, password: z.string().min(1, "Password is required") });
const verifySchema = z.object({ email, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });
const resendSchema = z.object({ email });
const refreshSchema = z.object({ refreshToken: z.string().min(1) });
const forgotSchema = z.object({ email });
const resetSchema = z.object({
  email,
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code"),
  password: newPassword,
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

const changeSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  password: newPassword,
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

const listErrors = (zodError) => zodError.issues.map((issue) => issue.message);

// What we send back after any successful login (password, code or refresh)
const sessionReply = (session, user) => ({
  accessToken: session.access_token,
  refreshToken: session.refresh_token,
  expiresIn: session.expires_in,
  user: { id: user.id, email: user.email },
});

// ---- POST /api/auth/signup
router.post("/signup", async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const { firstName, lastName, email, password } = parsed.data;

  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { first_name: firstName, last_name: lastName } },   // read by our DB trigger
  });
  if (error) {
    console.error("Sign-up failed:", error.message);
    return res.status(400).json({ errors: [error.message] });
  }
  // Same reply whether or not the email already existed (don't reveal who is registered)
  res.status(201).json({ message: "Account created. We've emailed you a 6-digit code." });
});

// ---- POST /api/auth/verify-email: check the 6-digit code; success = verified AND logged in
router.post("/verify-email", async (req, res) => {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const { email, code } = parsed.data;

  const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
  if (error || !data.session) {
    return res.status(400).json({ errors: ["That code is invalid or has expired. Request a new one."] });
  }

  await pool.query(
    "INSERT INTO audit_logs (actor_id, action) VALUES ($1, 'email.verified')", [data.user.id]
  );
  res.json(sessionReply(data.session, data.user));
});

// ---- POST /api/auth/resend-code: "Didn't get a code? Click to resend"
router.post("/resend-code", async (req, res) => {
  const parsed = resendSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });

  const { error } = await supabase.auth.resend({ type: "signup", email: parsed.data.email });
  if (error) console.error("Resend failed:", error.message);
  // Same reply either way (don't reveal whether the email exists)
  res.json({ message: "If that email is waiting for verification, a new code has been sent." });
});

// ---- POST /api/auth/login
// Supabase's own "update user" endpoint, called with a session for that user.
// Returns null when it worked, or a friendly message when it didn't.
async function setPassword(accessToken, password) {
  const update = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    method: "PUT",
    headers: {
      apikey: process.env.SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ password }),
  });
  if (update.ok) return null;
  const detail = await update.json().catch(() => ({}));
  console.error("Password update failed:", update.status, detail.msg || detail.message || "");
  const samePassword = String(detail.error_code || detail.msg || "").includes("same_password")
    || String(detail.msg || "").toLowerCase().includes("different from the old");
  return samePassword ? "Choose a password different from your old one." : "We couldn't change your password. Please try again.";
}

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const { email, password } = parsed.data;

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.message.toLowerCase().includes("email not confirmed")) {
      return res.status(403).json({ errors: ["Please verify your email before logging in."], needsVerification: true });
    }
    return res.status(401).json({ errors: ["Invalid email or password."] });   // never say which part
  }

  await pool.query("INSERT INTO audit_logs (actor_id, action) VALUES ($1, 'login')", [data.user.id]);
  res.json(sessionReply(data.session, data.user));
});

// ---- POST /api/auth/forgot-password  { email }: email a 6-digit reset code
router.post("/forgot-password", async (req, res) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });

  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email);
  if (error) console.error("Password reset email failed:", error.message);
  // Same reply either way: never reveal whether an email has a PaySplit account
  res.json({ message: "If that email has a PaySplit account, we've sent a 6-digit code to it." });
});

// ---- POST /api/auth/reset-password  { email, code, password, confirmPassword }
// 1. the code proves the person owns the email (Supabase gives us a short session)
// 2. with that session we set the new password
// 3. we reply with a normal login, so the user goes straight to the dashboard
router.post("/reset-password", async (req, res) => {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const { email, code, password } = parsed.data;

  const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "recovery" });
  if (error || !data.session) {
    return res.status(400).json({ errors: ["That code is wrong or has expired. Request a new one."] });
  }

  // Set the new password with the session the code just gave us
  const problem = await setPassword(data.session.access_token, password);
  if (problem) return res.status(400).json({ errors: [problem] });

  await pool.query("UPDATE profiles SET password_changed_at = now() WHERE id = $1", [data.user.id]);
  await pool.query("INSERT INTO audit_logs (actor_id, action) VALUES ($1, 'password.reset')", [data.user.id]);
  res.json(sessionReply(data.session, data.user));
});

// ---- POST /api/auth/change-password  { currentPassword, password, confirmPassword } (logged in)
// 1. check the current password by signing in with it (this also gives a fresh session)
// 2. set the new password with that session
// 3. reply with the fresh session, so the user stays logged in
router.post("/change-password", requireAuth, async (req, res) => {
  const parsed = changeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const { currentPassword, password } = parsed.data;

  const { data, error } = await supabase.auth.signInWithPassword({ email: req.user.email, password: currentPassword });
  if (error || !data.session) return res.status(400).json({ errors: ["Your current password is incorrect."] });

  const problem = await setPassword(data.session.access_token, password);
  if (problem) return res.status(400).json({ errors: [problem] });

  await pool.query("UPDATE profiles SET password_changed_at = now() WHERE id = $1", [req.user.id]);
  await pool.query("INSERT INTO audit_logs (actor_id, action) VALUES ($1, 'password.change')", [req.user.id]);
  res.json(sessionReply(data.session, data.user));
});

// ---- POST /api/auth/refresh: swap a refresh token for a fresh access token
router.post("/refresh", async (req, res) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: ["Missing refresh token."] });

  const { data, error } = await supabase.auth.refreshSession({ refresh_token: parsed.data.refreshToken });
  if (error || !data.session) return res.status(401).json({ errors: ["Session expired. Please log in again."] });
  res.json(sessionReply(data.session, data.user));
});

module.exports = router;