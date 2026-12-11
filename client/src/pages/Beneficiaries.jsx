import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useApi } from "../hooks/useApi";
import { CATEGORY_COLOURS } from "../constants";
import BeneficiaryForm from "../components/BeneficiaryForm";
import ErrorBox from "../components/ErrorBox";
import TransferList from "../components/TransferList";

export default function Beneficiaries() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const creating = params.get("new") === "1";
  const { data, error, loading, reload } = useApi("/api/beneficiaries");

  function handleSaved(b, { createRule }) {
    setParams({});
    if (createRule) navigate(`/rules/new?destinationType=beneficiary&destinationId=${b.id}`);
    else reload();
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Beneficiaries</h1>
          <p className="muted">People and businesses you send money to on payday.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn-primary" onClick={() => setParams({ new: "1" })}>+ Add Beneficiary</button>
        </div>
      </div>

      {loading && <p className="page-loading">Loading beneficiaries…</p>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && data.length === 0 && (
        <div className="card state-box">
          <h2>No beneficiaries saved</h2>
          <p className="muted">Add family, your landlord or anyone you pay regularly.</p>
          <button type="button" className="btn-primary" onClick={() => setParams({ new: "1" })}>Add your first beneficiary</button>
        </div>
      )}

      {data && data.length > 0 && (
        <div className="tile-grid">
          {data.map((b) => (
            <Link key={b.id} to={`/beneficiaries/${b.id}`} className="card tile" style={{ "--accent": CATEGORY_COLOURS[b.category] }}>
              <div className="tile-top">
                <span className="wallet-icon" aria-hidden="true">{b.name[0]}</span>
                <span className="tag">{b.category}</span>
              </div>
              <h2 className="tile-name">{b.name}</h2>
              <p className="muted small">{b.bankName} · {b.accountNumberMasked}</p>
              {b.accountName && <p className="small">{b.accountName}</p>}
              <p className="small">{b.ruleId ? "✓ Has a split rule" : <span className="muted">No split rule yet</span>}</p>
            </Link>
          ))}
        </div>
      )}

      {creating && <BeneficiaryForm onClose={() => setParams({})} onSaved={handleSaved} />}
      <TransferList />
    </div>
  );
}
