require("dotenv").config();        // loads keys from the .env file (if it exists)
const app = require("./app");      // brings in the server we built in app.js
const { startEmailWorker } = require("./services/emailService");
const { startCleanup } = require("./services/cleanupService");

const PORT = process.env.PORT || 4000;   // use PORT from .env, or 4000 if not set

app.listen(PORT, () => {
  console.log(`PaySplit API running on port ${PORT}`);
  startEmailWorker();   // sends transactional emails every 15 seconds (PRD FR-24)
  startCleanup();       // removes sign-ups that never verified their email (after 7 days)
});