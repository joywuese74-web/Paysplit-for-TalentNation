// Thrown when an outside provider (Dojah, Monnify...) is down, slow, or rejects our keys.
// It is NOT the user's fault, so we show a "try again later" message, never the raw details.
class ProviderError extends Error {
  constructor(provider, detail) {
    super(`${provider}: ${detail}`);
    this.provider = provider;
  }
}

module.exports = ProviderError;
