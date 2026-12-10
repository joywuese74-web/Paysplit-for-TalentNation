const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const pool = require("./db/pool");
const authRoutes = require("./routes/auth");
const meRoutes = require("./routes/me");

const app = express();

app.use(helmet());          // security headers
app.use(cors());            // lets our frontend call this API
app.use(express.json());    // lets the server read JSON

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

app.use("/api/auth", authRoutes);   // sign-up and login (public)
app.use("/api/me", meRoutes);       // "who am I?" (protected)

module.exports = app;   // must be the LAST line