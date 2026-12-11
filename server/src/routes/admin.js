const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const monnify = require("../adapters/monnify");
const { handleMonnifyWebhook } = require("../services/webhookService");
const kyc = require("../services/kycService");

const router = express.Router();
router.use(requireAuth, requireAdmin);   // EVERY admin door: logged in AND an admin

const listErrors = (e) => e.issues.map((i) => i.message);

const simulateSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter the user's email"),
  amountKobo: z.number().int("Amount must be whole kobo").positive("Amount must be more than 0")
    .max(10_000_000_000, "Amount is too large for a test"),
});

// POST /api/admin/simulate-payment  { email, amountKobo }
// TEST TOOL: builds the same message Monnify sends when salary lands, signs it with our
// Monnify secret, and passes it through the SAME webhook code as a real payment.
// Saved with source 'admin_test' so it is never mistaken for real money.
router.post("/simulate-payment", async (req, res, next) => {
  try {
    const parsed = simulateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
    const { email, amountKobo } = parsed.data;

    const target = (await pool.query(
      `SELECT p.id, p.first_name, p.last_name, p.email, a.provider_ref, a.account_number, a.bank_name
       FROM profiles p LEFT JOIN salary_accounts a ON a.user_id = p.id AND a.status = 'active'
       WHERE p.email = $1`,
      [email]
    )).rows[0];
    if (!target) return res.status(404).json({ errors: ["No user with that email."] });
    if (!target.provider_ref) {
      return res.status(409).json({ errors: ["That user has no active salary account yet. They must finish identity verification first."] });
    }

    const reference = `SIM-${Date.now()}`;
    const payload = {
      eventType: "SUCCESSFUL_TRANSACTION",
      eventData: {
        transactionReference: reference,
        paymentReference: reference,
        amountPaid: (amountKobo / 100).toFixed(2),
        totalPayable: (amountKobo / 100).toFixed(2),
        currency: "NGN",
        paidOn: new Date().toISOString(),
        paymentStatus: "PAID",
        paymentMethod: "ACCOUNT_TRANSFER",
        paymentDescription: "Salary (admin test)",
        product: { type: "RESERVED_ACCOUNT", reference: target.provider_ref },
        destinationAccountInformation: { accountNumber: target.account_number, bankName: target.bank_name },
        customer: { email: target.email, name: `${target.first_name} ${target.last_name}` },
      },
    };
    const rawBody = Buffer.from(JSON.stringify(payload));
    const outcome = await handleMonnifyWebhook(rawBody, monnify.signWebhook(rawBody), { source: "admin_test" });

    await pool.query(
      "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'admin.simulate_payment', 'profile', $2, $3)",
      [req.user.id, target.id, { reference, amountKobo }]
    );
    res.status(201).json({ user: `${target.first_name} ${target.last_name}`, ...outcome });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/webhook-events: the last 20 messages from Monnify (newest first)
router.get("/webhook-events", async (req, res) => {
  const rows = (await pool.query(
    `SELECT provider, event_id, payload->>'eventType' AS event_type,
            payload->'eventData'->>'amountPaid' AS amount, received_at, processed_at
     FROM webhook_events ORDER BY received_at DESC LIMIT 20`
  )).rows;
  res.json(rows.map((r) => ({
    provider: r.provider, eventId: r.event_id, eventType: r.event_type,
    amountKobo: r.amount ? Math.round(Number(r.amount) * 100) : null,
    receivedAt: r.received_at, processedAt: r.processed_at,
  })));
});

// GET /api/admin/kyc-reviews: users whose ID name didn't match, waiting for a decision
router.get("/kyc-reviews", async (req, res) => {
  res.json(await kyc.listReviews());
});

// POST /api/admin/kyc-reviews/:userId  { decision: "allow" | "reject" }
const decisionSchema = z.object({ decision: z.enum(["allow", "reject"], { message: "Decision must be allow or reject" }) });
router.post("/kyc-reviews/:userId", async (req, res, next) => {
  try {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success || !z.string().uuid().safeParse(req.params.userId).success) {
      return res.status(400).json({ errors: parsed.success ? ["Invalid user."] : listErrors(parsed.error) });
    }
    res.json(await kyc.decideReview(req.user, req.params.userId, parsed.data.decision));
  } catch (err) {
    if (err instanceof kyc.KycError) return res.status(err.status).json({ errors: [err.message] });
    next(err);
  }
});

module.exports = router;
