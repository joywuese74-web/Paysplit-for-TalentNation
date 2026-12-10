// PaySplit split engine: pure logic, no database, no provider.
// All money is in KOBO (whole numbers). Percentages are BASIS POINTS (20% = 2000).

function runSplit(salaryKobo, rules) {
  // 1. Refuse bad input instead of guessing
  if (!Number.isSafeInteger(salaryKobo) || salaryKobo <= 0) {
    throw new Error("salaryKobo must be a positive whole number of kobo");
  }

  // NEW: no active rules means nothing to do. That isn't a failure, and we must not call it one.
  if (rules.length === 0) {
    return { salaryKobo, totalAllocated: 0, remaining: salaryKobo, status: "no_active_rules", allocations: [] };
  }

  // 2. Sort: lowest priority number first; if equal, the older rule first.
  const ordered = [...rules].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return new Date(a.createdAt) - new Date(b.createdAt);
  });

  let remaining = salaryKobo;
  const allocations = [];

  for (const rule of ordered) {
    // 3. Work out how much this rule asks for
    let requested;
    if (rule.method === "fixed") {
      requested = rule.value;
    } else {
      // Percentage of the ORIGINAL salary, rounded DOWN to the kobo
      requested = Math.floor((salaryKobo * rule.value) / 10000);
    }

    // 4. Decide: allocate in full, or skip
    if (requested <= 0) {
      allocations.push({ ruleId: rule.id, requested, actual: 0,
        status: "skipped", reason: "Amount rounds to zero" });
    } else if (requested <= remaining) {
      remaining -= requested;
      allocations.push({ ruleId: rule.id, requested, actual: requested,
        status: "allocated", reason: null });
    } else {
      allocations.push({ ruleId: rule.id, requested, actual: 0,
        status: "skipped", reason: `Insufficient funds (needed ${requested}, had ${remaining})` });
    }
  }

  // 5. Overall result
  const allocatedCount = allocations.filter((a) => a.status === "allocated").length;
  const skippedCount = allocations.length - allocatedCount;

  let status;
  if (allocatedCount === 0) status = "failed";
  else if (skippedCount > 0) status = "partially_completed";
  else status = "successful";

  return {
    salaryKobo,
    totalAllocated: salaryKobo - remaining,
    remaining,
    status,
    allocations,
  };
}

module.exports = { runSplit };