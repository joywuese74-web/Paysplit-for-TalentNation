import { useState } from "react";
import Modal from "./Modal";
import ErrorList from "./ErrorList";
import { api } from "../api";
import { BANKS, BENEFICIARY_CATEGORIES } from "../constants";

// Add a beneficiary. Saving never sends money.
export default function BeneficiaryForm({ onClose, onSaved }) {
  const [form, setForm] = useState({ name: "", category: "Family", bankCode: "058", accountNumber: "", accountName: "", narration: "" });
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function save(createRule) {
    setErrors([]);
    if (!/^\d{10}$/.test(form.accountNumber.trim())) return setErrors(["Account number must be exactly 10 digits"]);
    setBusy(true);
    try {
      const bank = BANKS.find((b) => b.code === form.bankCode);
      const saved = await api("/api/beneficiaries", {
        method: "POST",
        body: {
          name: form.name, category: form.category, bankCode: form.bankCode, bankName: bank.name,
          accountNumber: form.accountNumber.trim(), accountName: form.accountName || null, narration: form.narration || null,
        },
      });
      onSaved(saved, { createRule });
    } catch (err) {
      setErrors(err.messages || ["Couldn't save the beneficiary."]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Add a beneficiary" subtitle="Someone you send money to. Saving does not send any money." onClose={onClose} showLogo={false}>
      <form onSubmit={(e) => { e.preventDefault(); save(false); }} noValidate>
        <label className="field"><span>Beneficiary name</span>
          <input value={form.name} onChange={update("name")} placeholder="e.g. Mum" required />
        </label>
        <label className="field"><span>Category</span>
          <select value={form.category} onChange={update("category")}>
            {BENEFICIARY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <div className="field-row">
          <label className="field"><span>Bank</span>
            <select value={form.bankCode} onChange={update("bankCode")}>
              {BANKS.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Account number</span>
            <input value={form.accountNumber} onChange={update("accountNumber")} inputMode="numeric" maxLength={10} placeholder="10 digits" required />
          </label>
        </div>
        <label className="field"><span>Account name</span>
          <input value={form.accountName} onChange={update("accountName")} placeholder="As shown by the bank" />
        </label>
        <label className="field"><span>Narration (optional)</span>
          <input value={form.narration} onChange={update("narration")} placeholder="e.g. Monthly support" />
        </label>
        <ErrorList errors={errors} />
        <div className="modal-actions">
          <button type="submit" className="btn-outline" disabled={busy}>Save Beneficiary</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => save(true)}>Save &amp; Create Split Rule</button>
        </div>
      </form>
    </Modal>
  );
}
