// KYC: check the user's BVN/NIN, then their selfie, then open their salary account.
//
// kyc_status on the profile moves like this:
//   not_started --(step 1: ID found, name OK)--> pending --(step 2: selfie matches)--> approved
//                 (name doesn't match)        --> in_review    (selfie doesn't match) --> rejected
//   in_review --(admin allows it)--> pending (user enters the ID again, then the selfie)
//   in_review --(admin rejects it)--> rejected
// A rejected user can start again from step 1.
//
// We never store the full BVN/NIN: only the last 4 digits, in kyc_checks.
const pool = require("../db/pool");
const { withTransaction } = require("../db/tx");
const { namesMatch } = require("../core/nameMatch");
const { kycProviderFor, paymentProviderFor } = require("../adapters/regionRouter");
const ProviderError = require("../adapters/ProviderError");

// An error the user should see, with the HTTP status to send
class KycError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const PROVIDER_DOWN = "We couldn't reach our verification partner. Please try again in a few minutes.";
const ADMIN_ALLOWED = "Approved by admin after review";
const last4 = (idNumber) => idNumber.slice(-4);

function providerFor(user) {
  const provider = kycProviderFor(user.country);
  if (!provider) throw new KycError(400, "Identity verification isn't available in your country yet.");
  return provider;
}

async function recordCheck(db, user, provider, { method, idNumber, step, result, reason = null, confidence = null }) {
  await db.query(
    `INSERT INTO kyc_checks (user_id, provider, method, id_last4, step, result, reason, confidence)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [user.id, provider.name, method, last4(idNumber), step, result, reason, confidence]
  );
}

async function setStatus(db, user, status, method, action, metadata = {}) {
  await db.query("UPDATE profiles SET kyc_status = $2, kyc_method = $3 WHERE id = $1", [user.id, status, method]);
  await db.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata) VALUES ($1, $2, 'profile', $1, $3)",
    [user.id, action, metadata]
  );
}

// GET: where is this user in the KYC journey?
async function getStatus(user) {
  const provider = kycProviderFor(user.country);
  const account = (await pool.query(
    "SELECT account_number, account_name, bank_name, status FROM salary_accounts WHERE user_id = $1",
    [user.id]
  )).rows[0];
  const lastCheck = (await pool.query(
    "SELECT step, result, reason, created_at FROM kyc_checks WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1",
    [user.id]
  )).rows[0];

  return {
    status: user.kyc_status,
    method: user.kyc_method,
    sandbox: provider ? provider.isSandbox() : false,
    lastReason: user.kyc_status === "rejected" && lastCheck ? lastCheck.reason : null,
    reviewNote: user.kyc_status === "pending" && lastCheck?.reason === ADMIN_ALLOWED
      ? "Our team has reviewed your details. Enter your ID number again to continue."
      : null,
    salaryAccount: account
      ? { accountNumber: account.account_number, accountName: account.account_name, bankName: account.bank_name, status: account.status }
      : null,
  };
}

// STEP 1: look up the BVN/NIN and compare the name
async function checkIdentity(user, { method, idNumber }) {
  if (user.kyc_status === "approved") throw new KycError(409, "Your identity is already verified.");
  if (user.kyc_status === "in_review") {
    throw new KycError(409, "Your details are being reviewed. We'll notify you when it's done.");
  }
  const provider = providerFor(user);

  let identity;
  try {
    identity = await provider.lookupIdentity(method, idNumber);
  } catch (err) {
    if (err instanceof ProviderError) { console.error("KYC lookup failed:", err.message); throw new KycError(502, PROVIDER_DOWN); }
    throw err;
  }

  if (!identity) {
    await recordCheck(pool, user, provider, { method, idNumber, step: "identity", result: "failed", reason: `${method} not found` });
    throw new KycError(422, `We couldn't find that ${method}. Check the 11 digits and try again.`);
  }

  const profileName = { firstName: user.first_name, lastName: user.last_name };
  const nameOk = namesMatch(profileName, identity);

  // Did an admin already review this exact ID and allow the name difference?
  const allowed = (await pool.query(
    `SELECT 1 FROM kyc_checks WHERE user_id = $1 AND step = 'identity' AND result = 'passed'
     AND reason = $2 AND id_last4 = $3 AND method = $4 LIMIT 1`,
    [user.id, ADMIN_ALLOWED, last4(idNumber), method]
  )).rows.length > 0;

  // Sandbox test IDs belong to made-up people, so the name can't match yours there.
  // In live mode a mismatch goes to a person to review (like real banks do), unless already allowed.
  if (!nameOk && !provider.isSandbox() && !allowed) {
    const reason = `The name on your ${method} doesn't match the name on your PaySplit account.`;
    await withTransaction(async (db) => {
      await recordCheck(db, user, provider, { method, idNumber, step: "identity", result: "failed", reason });
      await setStatus(db, user, "in_review", method, "kyc.in_review", { step: "identity", reason: "name_mismatch" });
      await db.query(
        "INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'kyc.in_review', $2, $3)",
        [user.id, "We're reviewing your details", `${reason} Our team will review it, usually within 1 working day.`]
      );
    });
    return { status: "in_review" };
  }

  let note = null;
  if (!nameOk) note = allowed ? "Name difference allowed after admin review" : "Name check skipped (sandbox test data)";

  await withTransaction(async (db) => {
    await recordCheck(db, user, provider, {
      method, idNumber, step: "identity", result: "passed", reason: note,
    });
    await setStatus(db, user, "pending", method, "kyc.identity_passed", { method, sandbox: provider.isSandbox() });
  });

  return {
    status: "pending",
    // Show only the first name and an initial: enough for the user to recognise, not a data leak
    foundName: `${identity.firstName} ${identity.lastName.charAt(0)}.`,
    nameCheck: nameOk ? "matched" : allowed ? "allowed_after_review" : "skipped_in_sandbox",
  };
}

// STEP 2: compare the selfie with the ID photo. On success: approve and open the salary account.
async function checkSelfie(user, { method, idNumber, selfieImage }) {
  if (user.kyc_status === "approved") throw new KycError(409, "Your identity is already verified.");
  if (user.kyc_status !== "pending" || user.kyc_method !== method) {
    throw new KycError(409, "Please start again from step 1.");
  }
  const provider = providerFor(user);

  // The number must be the same one that passed step 1
  const passed = (await pool.query(
    `SELECT id_last4 FROM kyc_checks WHERE user_id = $1 AND step = 'identity' AND result = 'passed'
     ORDER BY created_at DESC LIMIT 1`,
    [user.id]
  )).rows[0];
  if (!passed || passed.id_last4 !== last4(idNumber)) throw new KycError(409, "Please start again from step 1.");

  let result;
  try {
    result = await provider.verifySelfie(method, idNumber, selfieImage);
  } catch (err) {
    if (err instanceof ProviderError) { console.error("KYC selfie failed:", err.message); throw new KycError(502, PROVIDER_DOWN); }
    throw err;
  }

  if (!result || !result.match) {
    const reason = "Your selfie didn't match the photo on your ID.";
    await withTransaction(async (db) => {
      await recordCheck(db, user, provider, {
        method, idNumber, step: "selfie", result: "failed", reason, confidence: result?.confidence ?? null,
      });
      await setStatus(db, user, "rejected", method, "kyc.rejected", { step: "selfie", confidence: result?.confidence ?? null });
      await db.query(
        "INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'kyc.rejected', $2, $3)",
        [user.id, "Identity verification unsuccessful", "Your selfie didn't match the photo on your ID. You can try again from the Verification page."]
      );
    });
    throw new KycError(422, `${reason} Try again facing the camera in good light, without glasses or a cap.`);
  }

  await withTransaction(async (db) => {
    await recordCheck(db, user, provider, { method, idNumber, step: "selfie", result: "passed", confidence: result.confidence });
    await setStatus(db, user, "approved", method, "kyc.approved", { method, confidence: result.confidence });
    await db.query(
      "INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'kyc.approved', $2, $3)",
      [user.id, "Identity verified", "You can now activate split rules. We're opening your salary account."]
    );
  });

  // KYC is approved even if the salary account fails; the user can retry that part on its own
  const salaryAccount = await openSalaryAccount(user, method, idNumber);
  return { status: "approved", salaryAccount };
}

// Open the user's salary (collection) account with the payment provider.
// Never throws: on failure it saves status 'failed' so the user can press "Try again".
async function openSalaryAccount(user, method, idNumber) {
  const payments = paymentProviderFor(user.country);
  const reference = `PAYSPLIT-${user.id}`;   // same reference every time = no duplicate accounts
  const accountName = `${user.first_name} ${user.last_name}`.trim();

  const existing = (await pool.query("SELECT * FROM salary_accounts WHERE user_id = $1", [user.id])).rows[0];
  if (existing && existing.status === "active") return toAccount(existing);
  if (!existing) {
    await pool.query(
      `INSERT INTO salary_accounts (user_id, provider, provider_ref, status) VALUES ($1, $2, $3, 'pending')
       ON CONFLICT (user_id) DO NOTHING`,
      [user.id, payments ? payments.name : "none", reference]
    );
  }

  try {
    if (!payments) throw new ProviderError("none", "no payment provider for this country");
    const acc = await payments.createSalaryAccount({ reference, accountName, email: user.email, method, idNumber });
    const saved = await withTransaction(async (db) => {
      const row = (await db.query(
        `UPDATE salary_accounts SET account_number = $2, account_name = $3, bank_name = $4, status = 'active'
         WHERE user_id = $1 RETURNING *`,
        [user.id, acc.accountNumber, acc.accountName, acc.bankName]
      )).rows[0];
      await db.query(
        "INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'salary_account.ready', $2, $3)",
        [user.id, "Your salary account is ready", `Give your employer ${acc.bankName} ${acc.accountNumber} to receive your salary.`]
      );
      await db.query(
        "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'salary_account.created', 'salary_account', $2)",
        [user.id, row.id]
      );
      return row;
    });
    return toAccount(saved);
  } catch (err) {
    console.error("Salary account creation failed:", err.message);
    const row = (await pool.query(
      "UPDATE salary_accounts SET status = 'failed' WHERE user_id = $1 RETURNING *", [user.id]
    )).rows[0];
    return toAccount(row);
  }
}

// "Try again" for the salary account (KYC already approved). Needs the BVN/NIN again, as we never store it.
async function retrySalaryAccount(user, { idNumber }) {
  if (user.kyc_status !== "approved") throw new KycError(403, "Complete identity verification first.");
  const passed = (await pool.query(
    `SELECT id_last4 FROM kyc_checks WHERE user_id = $1 AND step = 'selfie' AND result = 'passed'
     ORDER BY created_at DESC LIMIT 1`,
    [user.id]
  )).rows[0];
  if (!passed || passed.id_last4 !== last4(idNumber)) {
    throw new KycError(422, `Enter the same ${user.kyc_method} you verified with.`);
  }
  return openSalaryAccount(user, user.kyc_method, idNumber);
}

// ---------- Admin: review users whose name didn't match ----------

async function listReviews() {
  const rows = (await pool.query(
    `SELECT p.id, p.first_name, p.last_name, p.email, p.kyc_method,
            c.id_last4, c.reason, c.created_at
     FROM profiles p
     JOIN LATERAL (
       SELECT id_last4, reason, created_at FROM kyc_checks
       WHERE user_id = p.id AND step = 'identity' AND result = 'failed'
       ORDER BY created_at DESC LIMIT 1
     ) c ON true
     WHERE p.kyc_status = 'in_review'
     ORDER BY c.created_at`
  )).rows;
  return rows.map((r) => ({
    userId: r.id, name: `${r.first_name} ${r.last_name}`, email: r.email, method: r.kyc_method,
    idLast4: r.id_last4, reason: r.reason, submittedAt: r.created_at,
  }));
}

// decision: "allow" (user continues to the selfie) or "reject"
async function decideReview(admin, userId, decision) {
  const user = (await pool.query("SELECT * FROM profiles WHERE id = $1", [userId])).rows[0];
  if (!user || user.kyc_status !== "in_review") throw new KycError(404, "No review waiting for this user.");
  const last = (await pool.query(
    `SELECT provider, method, id_last4 FROM kyc_checks WHERE user_id = $1 AND step = 'identity' AND result = 'failed'
     ORDER BY created_at DESC LIMIT 1`,
    [userId]
  )).rows[0];

  const allow = decision === "allow";
  await withTransaction(async (db) => {
    await db.query(
      `INSERT INTO kyc_checks (user_id, provider, method, id_last4, step, result, reason)
       VALUES ($1, $2, $3, $4, 'identity', $5, $6)`,
      [userId, last.provider, last.method, last.id_last4, allow ? "passed" : "failed",
       allow ? ADMIN_ALLOWED : "Rejected by admin after review"]
    );
    await db.query("UPDATE profiles SET kyc_status = $2 WHERE id = $1", [userId, allow ? "pending" : "rejected"]);
    await db.query(
      "INSERT INTO notifications (user_id, type, title, body) VALUES ($1, $2, $3, $4)",
      allow
        ? [userId, "kyc.review_allowed", "Your details were approved", "Please finish identity verification: enter your ID again, then take a selfie."]
        : [userId, "kyc.review_rejected", "Identity verification unsuccessful", "We couldn't confirm your details. Use an ID in your own name, or contact support."]
    );
    await db.query(
      "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, $2, 'profile', $3)",
      [admin.id, allow ? "kyc.review_allowed" : "kyc.review_rejected", userId]
    );
  });
  return { userId, status: allow ? "pending" : "rejected" };
}

function toAccount(row) {
  return row
    ? { accountNumber: row.account_number, accountName: row.account_name, bankName: row.bank_name, status: row.status }
    : null;
}

module.exports = { KycError, getStatus, checkIdentity, checkSelfie, retrySalaryAccount, listReviews, decideReview };
