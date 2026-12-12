const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const pool = require("./db/pool");
const authRoutes = require("./routes/auth");
const meRoutes = require("./routes/me");
const walletRoutes = require("./routes/wallets");
const beneficiaryRoutes = require("./routes/beneficiaries");
const ruleRoutes = require("./routes/rules");
const splitRoutes = require("./routes/splits");
const transactionRoutes = require("./routes/transactions");
const dashboardRoutes = require("./routes/dashboard");
const kycRoutes = require("./routes/kyc");
const webhookRoutes = require("./routes/webhooks");
const adminRoutes = require("./routes/admin");
const transferRoutes = require("./routes/transfers");
const notificationRoutes = require("./routes/notifications");

const app = express();

app.use(helmet());          // security headers
// Render (our host) sits in front of the server, so trust its "real visitor IP" header.
// Without this, the rate limiter would see every visitor as the same person.
app.set("trust proxy", 1);

// CORS: which websites may call this API from a browser.
// On the live server CLIENT_URL = our Vercel address, so other websites are blocked.
// On your computer CLIENT_URL is not set, so any local address works.
const allowedOrigins = (process.env.CLIENT_URL || "").split(",").map((s) => s.trim()).filter(Boolean);
app.use(cors({
  origin: allowedOrigins.length > 0 ? allowedOrigins : true,
}));
// Webhooks come BEFORE express.json: checking Monnify's signature needs the body exactly as sent
app.use("/api/webhooks", webhookRoutes);             // Monnify calls these (public, signature-checked)

app.use(express.json({ limit: "2mb" }));   // lets the server read JSON (2mb so a selfie photo fits)

// Health check: is the server alive AND can it reach the database?
app.get("/health", async (req, res) => {
  try {
    const result = await pool.query("SELECT now() AS db_time");
    res.json({ status: "ok", db: "connected", dbTime: result.rows[0].db_time });
  } catch (err) {
    console.error("Database check failed:", err.message);
    res.status(503).json({ status: "error", db: "unreachable" });
  }
});

app.use("/api/auth", authRoutes);                    // sign-up and login (public)
app.use("/api/me", meRoutes);                        // profile (protected)
app.use("/api/wallets", walletRoutes);               // wallets (protected)
app.use("/api/beneficiaries", beneficiaryRoutes);    // beneficiaries (protected)
app.use("/api/rules", ruleRoutes);                   // split rules (protected)
app.use("/api/splits", splitRoutes);                 // split history + Run Now (protected)
app.use("/api/transactions", transactionRoutes);     // transaction history (protected)
app.use("/api/dashboard", dashboardRoutes);          // dashboard summary (protected)
app.use("/api/kyc", kycRoutes);                      // identity verification + salary account (protected)
app.use("/api/transfers", transferRoutes);           // send money out (protected)
app.use("/api/notifications", notificationRoutes);   // in-app notifications (protected)
app.use("/api/admin", adminRoutes);                  // admin tools (admins only)

// Unknown address
app.use((req, res) => {
  res.status(404).json({ errors: ["Not found."] });
});

// Safety net: log unexpected errors for us; show the user only a generic message
app.use((err, req, res, next) => {
  console.error("Unexpected error:", err);
  res.status(500).json({ errors: ["Something went wrong. Please try again."] });
});

module.exports = app;   // must be the LAST line