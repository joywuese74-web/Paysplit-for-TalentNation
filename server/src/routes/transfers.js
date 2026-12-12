const express = require("express");
const { z } = require("zod");
const rateLimit = require("express-rate-limit");
const { requireAuth } = require("../middleware/auth");
const transfers = require("../services/transferService");

const router = express.Router();
router.use(requireAuth);

// Money is leaving: limit how fast anyone can try (stops guessing account numbers or codes)
const sendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { errors: ["Too many attempts. Please wait 15 minutes and try again."] },
});

const CATEGORIES = ["Family", "Personal", "Rent", "Utilities", "Education", "Bills", "Other"];
const account = z.object({
  bankCode: z.string().trim().regex(/^\d{3,6}$/, "Choose a valid bank"),
  bankName: z.string().trim().min(1, "Choose a valid bank"),
  accountNumber: z.string().trim().regex(/^\d{10}$/, "Account number must be exactly 10 digits"),
  category: z.enum(CATEGORIES).optional(),
});

const sendSchema = z.object({
  walletId: z.string().uuid("Choose a wallet"),
  beneficiaryId: z.string().uuid().optional(),
  newAccount: account.optional(),
  amountKobo: z.number().int("Amount must be whole kobo").positive("Amount must be more than 0"),
  narration: z.string().trim().max(60, "Note must be 60 characters or fewer").optional(),
  requestId: z.string().uuid(),   // made once by the browser per "Send": a double click can't send twice
}).refine((b) => Boolean(b.beneficiaryId) !== Boolean(b.newAccount), {
  message: "Choose a saved beneficiary or enter a new account",
  path: ["beneficiaryId"],
});

const idSchema = z.string().uuid();
const listErrors = (e) => e.issues.map((i) => i.message);

// Turns TransferError into a friendly reply; anything else goes to the app's error handler
function handle(work) {
  return async (req, res, next) => {
    try {
      await work(req, res);
    } catch (err) {
      if (err instanceof transfers.TransferError) return res.status(err.status).json({ errors: [err.message] });
      next(err);
    }
  };
}

function needId(req, res) {
  if (!idSchema.safeParse(req.params.id).success) {
    res.status(404).json({ errors: ["Transfer not found."] });
    return false;
  }
  return true;
}

// GET /api/transfers?walletId=// GET /api/transfers?walletId=: my latest outgoing transfersbeneficiaryId=: my latest outgoing transfers (both filters optional)
router.get("/", handle(async (req, res) => {
  const walletId = idSchema.safeParse(req.query.walletId).success ? req.query.walletId : undefined;
  const beneficiaryId = idSchema.safeParse(req.query.beneficiaryId).success ? req.query.beneficiaryId : undefined;
  res.json(await transfers.listTransfers(req.user, { walletId, beneficiaryId }));
}));

// POST /api/transfers/check-account { bankCode, bankName, accountNumber }: whose account is this?
router.post("/check-account", sendLimiter, handle(async (req, res) => {
  const parsed = account.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  res.json(await transfers.checkAccount(req.user, parsed.data));
}));

// POST /api/transfers: send money from a wallet
router.post("/", sendLimiter, handle(async (req, res) => {
  const parsed = sendSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  res.status(201).json(await transfers.sendFromWallet(req.user, parsed.data));
}));

// POST /api/transfers/:id/authorize { code }: the one-time code Monnify emailed
router.post("/:id/authorize", sendLimiter, handle(async (req, res) => {
  if (!needId(req, res)) return;
  const parsed = z.object({ code: z.string().trim().regex(/^\d{4,8}$/, "Enter the code from the email") }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  res.json(await transfers.authorize(req.user, req.params.id, parsed.data.code));
}));

// POST /api/transfers/:id/refresh: send it if never sent, otherwise check its status
router.post("/:id/refresh", handle(async (req, res) => {
  if (!needId(req, res)) return;
  res.json(await transfers.refresh(req.user, req.params.id));
}));

module.exports = router;
