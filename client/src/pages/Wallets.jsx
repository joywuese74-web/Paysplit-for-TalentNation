import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useApi } from "../hooks/useApi";
import { naira } from "../format";
import { CATEGORY_COLOURS } from "../constants";
import WalletForm from "../components/WalletForm";
import ErrorBox from "../components/ErrorBox";

export default function Wallets() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const creating = params.get("new") === "1";
  const { data, error, loading, reload } = useApi("/api/wallets");
  const total = (data || []).reduce((sum, w) => sum + w.balanceKobo, 0);

  function handleSaved(wallet, { createRule }) {
    setParams({});
    if (createRule) navigate(`/rules/new?destinationType=wallet&destinationId=${wallet.id}`);
    else reload();
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>My Wallet</h1>
          <p className="muted">Total in wallets: <strong>{naira(total)}</strong></p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn-primary" onClick={() => setParams({ new: "1" })}>+ Create Wallet</button>
        </div>
      </div>

      {loading && <p className="page-loading">Loading wallets…</p>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && data.length === 0 && (
        <div className="card state-box">
          <h2>No wallets yet</h2>
          <p className="muted">Create a wallet for rent, savings or any goal, then add a split rule to fill it on payday.</p>
          <button type="button" className="btn-primary" onClick={() => setParams({ new: "1" })}>Create your first wallet</button>
        </div>
      )}

      {data && data.length > 0 && (
        <div className="tile-grid">
          {data.map((w) => (
            <Link key={w.id} to={`/wallets/${w.id}`} className="card tile" style={{ "--accent": CATEGORY_COLOURS[w.category] }}>
              <div className="tile-top">
                <span className="wallet-icon" aria-hidden="true">{w.name[0]}</span>
                <span className="tag">{w.category}</span>
              </div>
              <h2 className="tile-name">{w.name}</h2>
              <p className="big">{naira(w.balanceKobo)}</p>
              {w.targetKobo ? (
                <>
                  <div className="progress" role="progressbar" aria-valuenow={w.progressPercent} aria-valuemin={0} aria-valuemax={100}
                    aria-label={`${w.progressPercent}% of target`}>
                    <span style={{ width: `${w.progressPercent}%` }} />
                  </div>
                  <p className="muted small">{w.progressPercent}% of {naira(w.targetKobo)} target</p>
                </>
              ) : (
                <p className="muted small">No target set</p>
              )}
              <p className="small">{w.ruleId ? "✓ Has a split rule" : <span className="muted">No split rule yet</span>}</p>
            </Link>
          ))}
        </div>
      )}

      {creating && <WalletForm onClose={() => setParams({})} onSaved={handleSaved} />}
    </div>
  );
}
