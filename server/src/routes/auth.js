const express = require("express");
const { z } = require("zod");
const rateLimit = require("express-rate-limit");
const supabase = require("../db/supabase");
const pool = require("../db/pool");

const router = express.Router();

// ---- Rate limit: max 10 tries per 15 minutes per visitor (stops password guessing)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait 15 minutes and try again." },
});
router.use(authLimiter);

// ---- What a valid sign-up looks like
const signupSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required"),
  lastName: z.string().trim().min(1, "Last name is required"),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Za-z]/, "Password must contain a letter")
    .regex(/[0-9]/, "Password must contain a number"),
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

// Turn zod's errors into a simple list of messages
const listErrors = (zodError) => zodError.issues.map((issue) => issue.message);

// ---- POST /api/auth/signup
router.post("/signup", async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ errors: listErrors(parsed.error) });
  }
  const { firstName, lastName, email, password } = parsed.data;

  const { error } = await supabase.auth.signUp({
    email,
    password,
    // This "metadata" is what our database trigger reads to create the profile
    options: { data: { first_name: firstName, last_name: lastName } },
  });

  if (error) {
    console.error("Sign-up failed:", error.message);
    return res.status(400).json({ errors: [error.message] });
  }

  // Same reply whether or not the email already had an account,
  // so nobody can use this form to discover who is registered.
  return res.status(201).json({
    message: "Account created. Check your email for a verification link.",
  });
});

// ---- POST /api/auth/login
router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ errors: listErrors(parsed.error) });
  }
  const { email, password } = parsed.data;

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    if (error.message.toLowerCase().includes("email not confirmed")) {
      return res.status(403).json({ errors: ["Please verify your email before logging in."] });
    }
    // Never say WHICH part was wrong
    return res.status(401).json({ errors: ["Invalid email or password."] });
  }

  // Audit log: record every successful login (the Scope requires this)
  await pool.query(
    "INSERT INTO audit_logs (actor_id, action) VALUES ($1, 'login')",
    [data.user.id]
  );

  return res.json({
    accessToken: data.session.access_token,
    expiresIn: data.session.expires_in,
    user: { id: data.user.id, email: data.user.email },
  });
});

module.exports = router;