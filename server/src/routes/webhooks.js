const express = require("express");
const { handleMonnifyWebhook, WebhookError } = require("../services/webhookService");

const router = express.Router();

// POST /api/webhooks/monnify
// Public (Monnify has no PaySplit login), so it is protected by Monnify's signature instead.
// express.raw keeps the body as raw bytes, exactly as Monnify signed it.
router.post("/monnify", express.raw({ type: "*/*", limit: "1mb" }), async (req, res, next) => {
  try {
    const outcome = await handleMonnifyWebhook(req.body, req.headers["monnify-signature"]);
    res.json({ received: true, result: outcome.result });   // 200 = "got it, don't send again"
  } catch (err) {
    if (err instanceof WebhookError) return res.status(err.status).json({ errors: [err.message] });
    next(err);   // 500 = Monnify will retry later, which is safe
  }
});

module.exports = router;
