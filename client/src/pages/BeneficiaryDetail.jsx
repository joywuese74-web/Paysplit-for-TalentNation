import { Link, useParams } from "react-router-dom";
import { useApi } from "../hooks/useApi";
import { naira, shortDate, ruleAmount } from "../format";
import StatusPill from "../components/StatusPill";
import ErrorBox from "../components/ErrorBox";

function LinkedRule({ ruleId, beneficiaryId }) {
  const { data: rule, error, loading } = useApi(`/api/rules/${ruleId}`);
  if (loading) return <p className="muted">Loading rule…</p>;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="rule-line">
      <div><strong>{rule.name}</strong><br /><span className="muted small">{ruleAmount(rule)} · priority {rule.priority}</span></div>
      <StatusPill status={rule.status} />
      <Link to={`/rules/${rule.id}/edit?from=/beneficiaries/${beneficiaryId}`} className="btn-outline">Reconfigure</Link>
    </div>
  );
}

export default function BeneficiaryDetail() {
  const { id } = useParams();
  const { data: b, error, loading, reload } = useApi(`/api/beneficiaries/${id}`);
  const transfers = useApi(`/api/transactions?type=beneficiary_transfer&limit=50`);

  if (loading) return <p className="page-loading">Loading beneficiary…</p>;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  // Transfers to this beneficiary (their description ends with "-> <name>")
  const mine = (transfers.data?.items || []).filter((t) => t.description?.endsWith(`-> ${b.name}`));

  return (
    <div>
      <p><Link to="/beneficiaries" className="small">‹ All beneficiaries</Link></p>
      <div className="page-head">
        <div>
          <h1>{b.name}</h1>
          <p className="muted">{b.category} · added {shortDate(b.createdAt)}</p>
        </div>
      </div>

      <div className="cards two">
        <article className="card">
          <h2>Payment details</h2>
          <dl className="details">
            <dt>Bank</dt><dd>{b.bankName}</dd>
            <dt>Account number</dt><dd>{b.accountNumberMasked}</dd>
            <dt>Account name</dt><dd>{b.accountName || "—"}</dd>
            <dt>Narration</dt><dd>{b.narration || "—"}</dd>
          </dl>
        </article>
        <article className="card">
          <h2>Split rule</h2>
          {b.ruleId ? (
            <LinkedRule ruleId={b.ruleId} beneficiaryId={b.id} />
          ) : (
            <>
              <p className="muted">No split rule sends money to {b.name} yet.</p>
              <Link to={`/rules/new?destinationType=beneficiary&destinationId=${b.id}`} className="btn-primary">Create split rule</Link>
            </>
          )}
        </article>
      </div>

      <article className="card">
        <h2>Transfer history</h2>
        {transfers.loading && <p className="muted">Loading…</p>}
        {transfers.error && <ErrorBox error={transfers.error} onRetry={transfers.reload} />}
        {transfers.data && mine.length === 0 && <p className="muted state-box">No transfers to {b.name} yet.</p>}
        {mine.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th scope="col">Rule</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col" className="num">Amount</th></tr></thead>
              <tbody>
                {mine.map((t) => (
                  <tr key={t.id}>
                    <td>{t.description}</td>
                    <td>{shortDate(t.createdAt)}</td>
                    <td><StatusPill status={t.status} /></td>
                    <td className="num">{naira(t.amountKobo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>
    </div>
  );
}
