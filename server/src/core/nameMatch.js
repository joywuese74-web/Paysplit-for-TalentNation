// Does the name on the ID match the name the user signed up with?
// Pure logic (no database, no internet), so it is easy to test.
//
// Rules:
//  - ignore capitals, spaces, hyphens and full stops ("Ada-Obi" = "ada obi")
//  - the user's first name AND last name must both appear on the ID
//  - the order does not matter (IDs sometimes swap first and last name)
//  - a middle name on the ID is allowed

function words(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z\s-]/g, "")   // keep letters, spaces and hyphens only
    .split(/[\s-]+/)
    .filter(Boolean);
}

function namesMatch(profile, idName) {
  const idWords = new Set([
    ...words(idName.firstName),
    ...words(idName.middleName),
    ...words(idName.lastName),
  ]);
  const mine = [...words(profile.firstName), ...words(profile.lastName)];
  if (mine.length === 0 || idWords.size === 0) return false;
  return mine.every((w) => idWords.has(w));
}

module.exports = { namesMatch };
