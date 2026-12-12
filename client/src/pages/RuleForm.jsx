import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useApi } from "../hooks/useApi";
import { toKobo, koboToInput, percentToBp, ruleAmount } from "../format";
import ErrorBox from "../components/ErrorBox";
import ErrorList from "../components/ErrorList";

// One page for both "New rule" (/rules/new) and "Reconfigure rule" (/rules/:id/edit)
function Form({ existing, wallets, beneficiaries }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editing = Boolean(existing);
  const backTo = params.get("from") || "/rules";

  const [form, setForm] = useState({
    name: existing?.name || "",
    destinationType: existing?.destinationType || params.get("destinationType") || "wallet",
    destinationId: existing?.destinationId || params.get("destinationId") || "",
    method: existing?.method || "fixed",
    value: existing ? (existing.method === "fixed" ? koboToInput(existing.value) : String(existing.value / 100)) : "",
    priority: existing?.priority || 1,
    activate: true,
  });
  const [step, setStep] = useState("edit");   // edit -> review
  const [errors, setErrors] = useState([]);
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const update = (field) => (e) => setForm({ ...form, [field]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  const options = form.destinationType === "wallet" ? wallets : beneficiaries;
  const destination = [...wallets, ...beneficiaries].find((d) => d.id === form.destinationId);
  const value = form.method === "fixed" ? toKobo(form.value) : percentToBp(form.value);

  function review(e) {
    e.preventDefault();
    const problems = [];
    if (!form.name.trim()) problems.push("Give the rule a name");
    if (!form.destinationId) problems.push("Choose a destination");
    if (!value || value <= 0) problems.push(form.method === "fixed" ? "Enter an amount, e.g. 80000" : "Enter a percentage between 0 and 100");
    setErrors(problems);
    if (problems.length === 0) setStep("review");
  }

  async function save() {
    setErrors([]);
    setBusy(true);
    try {
      let rule;
      if (editing) {
        rule = await api(`/api/rules/${existing.id}`, {
          method: "PUT", body: { name: form.name, method: form.method, value, priority: Number(form.priority) },
        });
      } else {
        rule = await api("/api/rules", {
          method: "POST",
          body: { name: form.name, destinationType: form.destinationType, destinationId: form.destinationId,
                  method: form.method, value, priority: Number(form.priority) },
        });
      }
      if (form.activate && rule.status !== "active") {
        try {
          await api(`/api/rules/${rule.id}/activate`, { method: "POST" });
        } catch (err) {
          // Saved, but couldn't activate (usually KYC not approved yet)
          setStep("edit");
          setInfo(`Saved as a draft. ${err.messages?.join(" ") || ""}`);
          return;
        }
      }
      navigate(backTo);
    } catch (err) {
      setStep("edit");
      if (err.status === 409 && err.data?.existingRuleId) {
        setErrors([...err.messages]);
        setInfo("");
        navigate(`/rules/${err.data.existingRuleId}/edit?from=${encodeURIComponent(backTo)}`, { replace: true });
        return;
      }
      setErrors(err.messages || ["Couldn't save the rule."]);
    } finally {
      setBusy(false);
    }
  }

  if (step === "review") {
    const preview = { method: form.method, value };
    return (
      <article className="card narrow">
        <h2>Review your rule</h2>
        <dl className="details">
          <dt>Name</dt><dd>{form.name}</dd>
          <dt>Destination</dt><dd>{destination?.name} ({form.destinationType})</dd>
          <dt>Amount</dt><dd>{ruleAmount(preview)}</dd>
          <dt>Priority</dt><dd>{form.priority} {Number(form.priority) === 1 ? "(runs first)" : ""}</dd>
          <dt>After saving</dt><dd>{form.activate ? "Activate it" : "Keep it as a draft"}</dd>
        </dl>
        <p className="muted small">Saving a rule never moves money. Rules only run when a salary is confirmed. If there isn't enough left for this rule's full amount, it is skipped, never partly paid.</p>
        <ErrorList errors={errors} />
        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={() => setStep("edit")}>Back</button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Confirm"}</button>
        </div>
      </article>
    );
  }

  return (
    <form className="card narrow" onSubmit={review} noValidate>
      {info && <p className="form-info" role="status">{info}</p>}
      <label className="field"><span>Rule name</span>
        <input value={form.name} onChange={update("name")} placeholder="e.g. Monthly rent" />
      </label>

      <fieldset className="field" disabled={editing}>
        <legend>Destination type</legend>
        <div className="segmented">
          {["wallet", "beneficiary"].map((t) => (
            <button key={t} type="button" aria-pressed={form.destinationType === t}
              onClick={() => setForm({ ...form, destinationType: t, destinationId: "" })}>
              {t === "wallet" ? "Wallet" : "Beneficiary"}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="field"><span>Destination</span>
        <select value={form.destinationId} onChange={update("destinationId")} disabled={editing}>
          <option value="">Choose…</option>
          {options.map((d) => (
            <option key={d.id} value={d.id} disabled={!editing && Boolean(d.ruleId)}>
              {d.name}{!editing && d.ruleId ? " (already has a rule)" : ""}
            </option>
          ))}
        </select>
      </label>
      {options.length === 0 && (
        <p className="field-hint">
          No {form.destinationType === "wallet" ? "wallets" : "beneficiaries"} yet.{" "}
          <Link to={form.destinationType === "wallet" ? "/wallets?new=1" : "/wallets?tab=beneficiaries&new=1"}>Create one first</Link>
        </p>
      )}

      <fieldset className="field">
        <legend>How much</legend>
        <div className="segmented">
          {[["fixed", "Fixed amount"], ["percent", "Percentage"]].map(([m, label]) => (
            <button key={m} type="button" aria-pressed={form.method === m} onClick={() => setForm({ ...form, method: m, value: "" })}>{label}</button>
          ))}
        </div>
      </fieldset>
      <label className="field"><span>{form.method === "fixed" ? "Amount (₦)" : "Percentage of salary (%)"}</span>
        <input value={form.value} onChange={update("value")} inputMode="decimal" placeholder={form.method === "fixed" ? "e.g. 80000" : "e.g. 20"} />
      </label>
      {form.method === "percent" && <p className="field-hint">Percentages are always taken from the full salary, not from what's left.</p>}

      <label className="field"><span>Priority (1 runs first)</span>
        <select value={form.priority} onChange={update("priority")}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>

      <label className="checkbox"><input type="checkbox" checked={form.activate} onChange={update("activate")} /> Activate after saving</label>

      <ErrorList errors={errors} />
      <div className="modal-actions">
        <Link to={backTo} className="btn-outline">Cancel</Link>
        <button type="submit" className="btn-primary">Review</button>
      </div>
    </form>
  );
}

export default function RuleForm() {
  const { id } = useParams();
  const existing = useApi(id ? `/api/rules/${id}` : "/api/me");   // "/api/me" is just a cheap placeholder when creating
  const wallets = useApi("/api/wallets");
  const beneficiaries = useApi("/api/beneficiaries");

  const loading = existing.loading || wallets.loading || beneficiaries.loading;
  const error = existing.error || wallets.error || beneficiaries.error;

  return (
    <div>
      <p><Link to="/rules" className="small">‹ Split rules</Link></p>
      <div className="page-head"><h1>{id ? "Reconfigure rule" : "New split rule"}</h1></div>
      {loading && <p className="page-loading">Loading…</p>}
      {error && <ErrorBox error={error} />}
      {!loading && !error && (
        <Form key={id || "new"} existing={id ? existing.data : null} wallets={wallets.data} beneficiaries={beneficiaries.data} />
      )}
    </div>
  );
}
