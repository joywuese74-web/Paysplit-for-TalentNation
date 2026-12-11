// PORT: what PaySplit needs from ANY identity (KYC) provider.
// The rest of the app only talks to this shape, never to Dojah directly,
// so we can switch to Prembly or Smile ID by writing one new adapter.
//
// An adapter must provide:
//   name                                   e.g. "dojah"
//   isSandbox()                            true when using test data
//   lookupIdentity(method, idNumber)       -> { firstName, middleName, lastName, dateOfBirth } or null if not found
//   verifySelfie(method, idNumber, image)  -> { match: true/false, confidence: number|null } or null if not found
//
// method is "BVN" or "NIN". image is a base64 JPEG without the "data:..." prefix.
// If the provider is down or our keys are wrong, the adapter throws ProviderError.

const REQUIRED = ["lookupIdentity", "verifySelfie", "isSandbox"];

function checkKycAdapter(adapter) {
  for (const fn of REQUIRED) {
    if (typeof adapter[fn] !== "function") throw new Error(`KYC adapter "${adapter.name}" is missing ${fn}()`);
  }
  return adapter;
}

module.exports = { checkKycAdapter };
