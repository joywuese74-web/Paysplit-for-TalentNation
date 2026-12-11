// REGION ROUTER: picks the right provider for the user's country.
// Adding a country = one line here + (if needed) one new adapter file.
const { checkKycAdapter } = require("../ports/kycProvider");
const { checkPaymentAdapter } = require("../ports/paymentProvider");
const dojah = require("./dojah");
const monnify = require("./monnify");

const KYC_ADAPTERS = { dojah };
const PAYMENT_ADAPTERS = { monnify };

// Which provider each country uses
const KYC_BY_COUNTRY = { NG: "dojah" };
const PAYMENT_BY_COUNTRY = { NG: "monnify" };

// MVP: PaySplit launches in Nigeria, so a user with no country yet is treated as NG
function kycProviderFor(country) {
  const name = process.env.KYC_PROVIDER || KYC_BY_COUNTRY[country || "NG"];
  const adapter = KYC_ADAPTERS[name];
  if (!adapter) return null;   // country not supported yet
  return checkKycAdapter(adapter);
}

function paymentProviderFor(country) {
  const adapter = PAYMENT_ADAPTERS[PAYMENT_BY_COUNTRY[country || "NG"]];
  if (!adapter) return null;
  return checkPaymentAdapter(adapter);
}

module.exports = { kycProviderFor, paymentProviderFor };
