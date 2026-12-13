// Brevo: sends one email through Brevo's API (https://developers.brevo.com).
// Needs BREVO_API_KEY and EMAIL_FROM (a sender address verified in Brevo) on the server.
const ProviderError = require("./ProviderError");

const isConfigured = () => Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_FROM);

async function sendEmail({ to, toName, subject, html, text }) {
  let res;
  try {
    res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { name: process.env.EMAIL_FROM_NAME || "PaySplit", email: process.env.EMAIL_FROM },
        to: [{ email: to, name: toName || to }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    throw new ProviderError("brevo", `network error: ${err.message}`);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new ProviderError("brevo", `HTTP ${res.status} ${detail.slice(0, 200)}`);
  }
}

module.exports = { sendEmail, isConfigured };
