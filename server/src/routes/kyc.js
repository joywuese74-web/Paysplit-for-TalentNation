const express = require("express");
const { z } = require("zod");
const rateLimit = require("express-rate-limit");
const { requireAuth } = require("../middleware/auth");
const kyc = require("../services/kycService");

const router = express.Router();
router.use(requireAuth);

// Each check costs money in live mode and could be used to guess numbers, so limit tries
const kycLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { errors: ["Too many verification attempts. Please wait 15 minutes and try again."] },
});

const method = z.enum(["BVN", "NIN"], { message: "Choose BVN or NIN" });
const idNumber = z.string().trim().regex(/^\d{11}$/, "Enter the 11-digit number");

const identitySchema = z.object({ method, idNumber });

const selfieSchema = z.object({
  method,
  idNumber,
  selfieImage: z.string()
    // the browser sends "data:image/jpeg;base64,...."; Dojah wants only the part after the comma
    .transform((s) => s.replace(/^data:image\/\w+;base64,/, ""))
    .pipe(z.string()
      .min(1000, "Take a selfie first")
      .max(1_500_000, "That photo is too large. Please take it again.")
      .regex(/^[A-Za-z0-9+/=]+$/, "That photo couldn't be read. Please take it again.")),
});

const retrySchema = z.object({ idNumber });

const listErrors = (e) => e.issues.map((i) => i.message);

// Turns our KycError into a friendly reply; anything else goes to the app's error handler
function handle(work) {
  return async (req, res, next) => {
    try {
      await work(req, res);
    } catch (err) {
      if (err instanceof kyc.KycError) return res.status(err.status).json({ errors: [err.message] });
      next(err);
    }
  };
}

// GET /api/kyc: current status + salary account
router.get("/", handle(async (req, res) => {
  res.json(await kyc.getStatus(req.user));
}));

// POST /api/kyc/identity  { method: "BVN" | "NIN", idNumber }
router.post("/identity", kycLimiter, handle(async (req, res) => {
  const parsed = identitySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  res.json(await kyc.checkIdentity(req.user, parsed.data));
}));

// POST /api/kyc/selfie  { method, idNumber, selfieImage }
router.post("/selfie", kycLimiter, handle(async (req, res) => {
  const parsed = selfieSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  res.json(await kyc.checkSelfie(req.user, parsed.data));
}));

// POST /api/kyc/salary-account  { idNumber }   (retry if opening the account failed)
router.post("/salary-account", kycLimiter, handle(async (req, res) => {
  const parsed = retrySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  res.json({ salaryAccount: await kyc.retrySalaryAccount(req.user, parsed.data) });
}));

module.exports = router;
