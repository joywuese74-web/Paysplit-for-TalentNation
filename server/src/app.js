const express = require("express");
const helmet = require("helmet");
const cors = require("cors");

const app = express();

app.use(helmet());          // adds security headers to every response
app.use(cors());            // lets our frontend (another address) call this API
app.use(express.json());    // lets the server read JSON sent to it

// Health check: answers "I'm alive"
app.get("/health", (req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

module.exports = app;