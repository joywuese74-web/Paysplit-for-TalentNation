import { useState } from "react";
import { api } from "../api";
import { naira, toKobo, koboToInput } from "../format";
import Modal from "./Modal";
import ErrorList from "./ErrorList";

// Admin "Pay salary" (Figma): confirm, then send a TEST salary through the signed simulator.
// It goes through the same webhook code as a real Monnify payment, so the user's rules run.
export default function PaySalaryModal({ user, suggestedKobo, onClose, onPaid }) {
  const [amount, setAmount] = useState(koboToInput(suggestedKobo) || "");
  const [step, setStep] = useState("amount");   // amount -> confirm -> done
  const [result, setResult] = useState(null);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const amountKobo = toKobo(amount);

  async function pay() {
    setErrors([]);
    setBusy(true);
    try {
      setResult(await api("/api/admin/simulate-payment", { method: "POST", body: { email: user.email, amountKobo } }));
      setStep("done");
      onPaid();
    } catch (err) {
      setErrors(err.messages || ["The payment didn't go through."]);
      setStep("amount");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Pay salary" subtitle="Test payment (sandbox). No real money moves." onClose={onClose} showLogo={false}>
      {step === "amount" && (
        <form onSubmit={(e) => { e.preventDefault(); if (amountKobo) setStep("confirm"); else setErrors(["Enter an amount, e.g. 450000"]); }} noValidate>
          <dl className="pc-details">
            <dt>Employee</dt><dd>{user.name}</dd>
            <dt>Salary account</dt><dd>{user.accountNumber} · {user.bankName}</dd>
          </dl>
          <label className="field"><span>Amount (₦)</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="e.g. 450000" />
          </label>
          <ErrorList errors={errors} />
          <div className="modal-actions">
            <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary">Continue</button>
          </div>
        </form>
      )}
      {step === "confirm" && (
        <div>
          <p className="confirm-amount">{naira(amountKobo)}</p>
          <p className="center">to <strong>{user.name}</strong>'s salary account {user.accountNumber}</p>
          <p className="muted small center">Their active split rules will run straight away, exactly as for a real salary.</p>
          <ErrorList errors={errors} />
          <div className="modal-actions">
            <button type="button" className="btn-outline" onClick={() => setStep("amount")} disabled={busy}>Back</button>
            <button type="button" className="btn-primary" onClick={pay} disabled={busy}>{busy ? "Paying…" : "Confirm payment"}</button>
          </div>
        </div>
      )}
      {step === "done" && result && (
        <div>
          <div className="approved-badge" aria-hidden="true">✓</div>
          <p className="center"><strong>{naira(result.amountKobo)}</strong> paid to {result.user}.</p>
          <p className="muted small center">
            {result.split?.status ? `Split: ${result.split.status.replace(/_/g, " ")}.` : "No split ran (the user has no active rules)."}
          </p>
          <div className="modal-actions single">
            <button type="button" className="btn-primary" onClick={onClose}>Done</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
