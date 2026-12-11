// ADAPTER: Dojah (identity checks for Nigeria). Follows the KYC port in ports/kycProvider.js.
// Docs: https://docs.dojah.io  — every reply is wrapped in { "entity": { ... } }
const ProviderError = require("./ProviderError");

const baseUrl = () => process.env.DOJAH_BASE_URL || "https://sandbox.dojah.io";

function isSandbox() {
  return baseUrl().includes("sandbox");
}

// One place that talks to Dojah.
// Returns the "entity" on success, null when the ID simply wasn't found, throws ProviderError otherwise.
async function call(path, { method = "GET", body } = {}) {
  if (!process.env.DOJAH_APP_ID || !process.env.DOJAH_SECRET) {
    throw new ProviderError("dojah", "DOJAH_APP_ID or DOJAH_SECRET missing in .env");
  }

  let res;
  try {
    res = await fetch(baseUrl() + path, {
      method,
      headers: {
        AppId: process.env.DOJAH_APP_ID,
        Authorization: process.env.DOJAH_SECRET,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),   // give up after 30 seconds
    });
  } catch (err) {
    throw new ProviderError("dojah", `unreachable (${err.message})`);
  }

  const data = await res.json().catch(() => ({}));
  if (res.ok && data.entity) return data.entity;

  // 401/403 = our keys are wrong; 5xx = Dojah is having problems. Neither is the user's fault.
  if (res.status === 401 || res.status === 403 || res.status >= 500) {
    throw new ProviderError("dojah", `HTTP ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
  }
  return null;   // 400/404: the number was not found or is invalid
}

// Dojah's BVN and NIN replies use slightly different field names, so accept both
function toIdentity(e) {
  return {
    firstName: e.first_name || e.firstname || "",
    middleName: e.middle_name || e.middlename || "",
    lastName: e.last_name || e.surname || e.lastname || "",
    dateOfBirth: e.date_of_birth || e.birth_date || e.dob || null,
  };
}

// Step 1: is this a real BVN/NIN, and whose is it?
async function lookupIdentity(method, idNumber) {
  const n = encodeURIComponent(idNumber);
  const entity = method === "BVN"
    ? await call(`/api/v1/kyc/bvn/full?bvn=${n}`)
    : await call(`/api/v1/kyc/nin?nin=${n}`);
  return entity ? toIdentity(entity) : null;
}

// Step 2: does this selfie match the photo on the BVN/NIN record?
async function verifySelfie(method, idNumber, imageBase64) {
  const entity = method === "BVN"
    ? await call("/api/v1/kyc/bvn/verify", { method: "POST", body: { bvn: idNumber, selfie_image: imageBase64 } })
    : await call("/api/v1/kyc/nin/verify", { method: "POST", body: { nin: idNumber, selfie_image: imageBase64 } });
  if (!entity) return null;

  const sv = entity.selfie_verification || {};
  const confidence = sv.confidence_value === undefined ? null : Number(sv.confidence_value);
  return { match: sv.match === true, confidence, identity: toIdentity(entity) };
}

module.exports = { name: "dojah", isSandbox, lookupIdentity, verifySelfie };
