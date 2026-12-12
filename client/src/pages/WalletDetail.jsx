import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useApi } from "../hooks/useApi";
import { naira, shortDate, ruleAmount } from "../format";
import StatusPill from "../components/StatusPill";
import ErrorBox from "../components/ErrorBox";
import WalletForm from "../components/WalletForm";
import SendMoneyModal from "../components/SendMoneyModal";
import MoveToSalaryModal from "../components/MoveToSalaryModal";
import TransferList from "../components/TransferList";

function LinkedRule({ ruleId, walletId }) {
  const { data: rule, error, loading } = useApi(`/api/rules/${ruleId}`);
  if (loading) return <p className="muted">Loading rule…</p>;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="rule-line">
      <div><strong>{rule.name}</strong><br /><span className="muted small">{ruleAmount(rule)} · priority {rule.priority}</span></div>
      <StatusPill status={rule.status} />
      <Link to={`/rules/${rule.id}/edit?from=/wallets/${walletId}`} className="btn-outline">Reconfigure</Link>
    </div>
  );
}

export default function WalletDetail() {
  const { id } = useParams();
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const [moving, setMoving] = useState(false);
  const [sentCount, setSentCount] = useState(0);   // bumps after a send, so the lists reload
  const { data: w, error, loading, reload } = useApi(`/api/wallets/${id}`);
  const activity = useApi(`/api/transactions?walletId=${id}&limit=10&r=${sentCount}`);

  if (loading && !w) return <p className="page-loading">Loading wallet…</p>;   // keep the page (and any pop-up) while refreshing
  if (error && !w) return <ErrorBox error={error} onRetry={reload} />;

  return (
    <div>
      <p><Link to="/wallets" className="small">‹ All wallets</Link></p>
      <div className="page-head">
        <div>
          <h1>{w.name}</h1>
          <p className="muted">{w.category}{w.description ? ` · ${w.description}` : ""}</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn-outline" onClick={() => setEditing(true)}>Edit wallet</button>
          <button type="button" className="btn-outline" disabled={w.balanceKobo <= 0} onClick={() => setMoving(true)}>Move to salary account</button>
          <button type="button" className="btn-primary" disabled={w.balanceKobo <= 0} onClick={() => setSending(true)}>Send money</button>
        </div>
      </div>

      <div className="cards three">
        <article className="card">
          <h2>Available balance</h2>
          <p className="big">{naira(w.balanceKobo)}</p>
          <p className="muted small">Calculated from the ledger</p>
        </article>
        <article className="card">
          <h2>Target</h2>
          {w.targetKobo ? (
            <>
              <p className="big">{w.progressPercent}%</p>
              <div className="progress" aria-hidden="true"><span style={{ width: `${w.progressPercent}%` }} /></div>
              <p className="muted small">of {naira(w.targetKobo)}. Targets track progress only and never lock funds.</p>
            </>
          ) : (
            <p className="muted">No target set. <button type="button" className="link" onClick={() => setEditing(true)}>Add one</button></p>
          )}
        </article>
        <article className="card">
          <h2>Split rule</h2>
          {w.ruleId ? (
            <LinkedRule ruleId={w.ruleId} walletId={w.id} />
          ) : (
            <>
              <p className="muted">This wallet has no split rule yet.</p>
              <Link to={`/rules/new?destinationType=wallet&destinationId=${w.id}`} className="btn-primary">Create split rule</Link>
            </>
          )}
        </article>
      </div>

      <article className="card">
        <h2>Recent activity</h2>
        {activity.loading && <p className="muted">Loading…</p>}
        {activity.error && <ErrorBox error={activity.error} onRetry={activity.reload} />}
        {activity.data && activity.data.items.length === 0 && <p className="muted state-box">No money has moved into this wallet yet.</p>}
        {activity.data && activity.data.items.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th scope="col">Description</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col" className="num">Amount</th></tr></thead>
              <tbody>
                {activity.data.items.map((t) => (
                  <tr key={t.id}>
                    <td>{t.description}</td>
                    <td>{shortDate(t.createdAt)}</td>
                    <td><StatusPill status={t.status} /></td>
                    {t.from === w.name
                      ? <td className="num">−{naira(t.amountKobo)}</td>
                      : <td className="num good">+{naira(t.amountKobo)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>

      <TransferList walletId={w.id} refreshKey={sentCount} title="Money sent from this wallet" />

      {moving && (
        <MoveToSalaryModal wallet={w} onClose={() => setMoving(false)} onMoved={() => { setSentCount((n) => n + 1); reload(); }} />
      )}
      {sending && (
        <SendMoneyModal wallet={w} onClose={() => setSending(false)} onSent={() => { setSentCount((n) => n + 1); reload(); }} />
      )}
      {editing && <WalletForm wallet={w} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </div>
  );
}
