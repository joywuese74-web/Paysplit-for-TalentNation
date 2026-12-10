import { useState } from "react";
import Modal from "./Modal";
import ErrorList from "./ErrorList";
import { api } from "../api";
import { toKobo, koboToInput } from "../format";
import { WALLET_CATEGORIES } from "../constants";

// Create or edit a wallet. onSaved(wallet, { createRule }) is called after saving.
export default function WalletForm({ wallet, onClose, onSaved }) {
  const editing = Boolean(wallet);
  const [form, setForm] = useState({
    name: wallet?.name || "",
    category: wallet?.category || "Savings",
    target: koboToInput(wallet?.targetKobo),
    description: wallet?.description || "",
  });
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function save(createRule) {
    setErrors([]);
    const targetKobo = form.target.trim() === "" ? null : toKobo(form.target);
    if (form.target.trim() !== "" && (!targetKobo || targetKobo <= 0)) {
      return setErrors(["Target must be a positive amount, e.g. 500000"]);
    }
    setBusy(true);
    try {
      const body = { name: form.name, category: form.category, targetKobo, description: form.description || null };
      const saved = editing
        ? await api(`/api/wallets/${wallet.id}`, { method: "PUT", body })
        : await api("/api/wallets", { method: "POST", body });
      onSaved(saved, { createRule });
    } catch (err) {
      setErrors(err.messages || ["Couldn't save the wallet."]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={editing ? "Edit wallet" : "Create a wallet"} subtitle="Wallets hold money for a purpose, like rent or savings." onClose={onClose} showLogo={false}>
      <form onSubmit={(e) => { e.preventDefault(); save(false); }} noValidate>
        <label className="field"><span>Wallet name</span>
          <input value={form.name} onChange={update("name")} placeholder="e.g. Rent" required />
        </label>
        <label className="field"><span>Category</span>
          <select value={form.category} onChange={update("category")}>
            {WALLET_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="field"><span>Target amount (₦, optional)</span>
          <input value={form.target} onChange={update("target")} inputMode="decimal" placeholder="e.g. 500000" aria-describedby="target-hint" />
        </label>
        <p id="target-hint" className="field-hint">The target only tracks progress. It never locks your money.</p>
        <label className="field"><span>Description (optional)</span>
          <input value={form.description} onChange={update("description")} placeholder="What is this wallet for?" />
        </label>
        <ErrorList errors={errors} />
        <div className="modal-actions">
          <button type="submit" className="btn-outline" disabled={busy}>{editing ? "Save changes" : "Save Wallet"}</button>
          {!editing && (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => save(true)}>Save &amp; Create Split Rule</button>
          )}
        </div>
      </form>
    </Modal>
  );
}
