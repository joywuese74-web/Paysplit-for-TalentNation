// PORT: what PaySplit needs from ANY payment provider.
// Today the only adapter is Monnify; Paystack or Flutterwave could be added later.
//
// An adapter must provide:
//   name                                   e.g. "monnify"
//   createSalaryAccount({ reference, accountName, email, method, idNumber })
//        -> { accountNumber, accountName, bankName }
//        Calling it twice with the same reference must give back the SAME account (idempotent).
//
// Coming later: sendTransfer(...) and verifyWebhook(...).
// If the provider is down or rejects us, the adapter throws ProviderError.

const REQUIRED = ["createSalaryAccount"];

function checkPaymentAdapter(adapter) {
  for (const fn of REQUIRED) {
    if (typeof adapter[fn] !== "function") throw new Error(`Payment adapter "${adapter.name}" is missing ${fn}()`);
  }
  return adapter;
}

module.exports = { checkPaymentAdapter };
