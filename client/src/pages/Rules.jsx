import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useApi } from "../hooks/useApi";
import { naira, shortDate, ruleAmount } from "../format";
import StatusPill from "../components/StatusPill";
import ErrorBox from "../components/ErrorBox";
import ErrorList from "../components/ErrorList";

// ---- Run Now: review what would happen, then confirm (PRD FR-18)
function RunNow({ onDone }) {
  const { data, error, loading, reload } = useApi("/api/splits/run-now");
  const [result, setResult] = useState(null);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setErrors([]);
    setBusy(true);
    try {
      setResult(await api("/api/splits/run-now", { method: "POST" }));
      reload();
      onDone();
    } catch (err) {
      setErrors(err.messages || ["Couldn't run the split."]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card">
      <h2>Run Now</h2>
      {loading && <p className="muted">Checking for unsplit salary…</p>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {result && (
        <div className="form-info" role="status">
          Split done: {naira(result.totalAllocated)} allocated, {naira(result.remaining)} stays in your salary account.{" "}
          <Link to={`/splits/${result.executionId}`}>See breakdown</Link>
        </div>
      )}
      {data && !data.available && !result && <p className="muted">{data.message}</p>}
      {data && data.available && (
        <>
          <p>Salary of <strong>{naira(data.preview.salaryKobo)}</strong> is waiting to be split. Review before confirming:</p>
          {data.preview.status === "no_active_rules" ? (
            <p className="muted">You have no active rules, so nothing would be allocated. <Link to="/rules/new">Create a rule</Link></p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th scope="col">Rule</th><th scope="col">Destination</th><th scope="col">Result</th><th scope="col" className="num">Amount</th></tr></thead>
                <tbody>
                  {data.preview.allocations.map((a) => (
                    <tr key={a.ruleId}>
                      <td>{a.ruleName}</td>
                      <td>{a.destinationName}</td>
                      <td>{a.status === "allocated" ? <StatusPill status="success" /> : <><StatusPill status="skipped" /><br /><small className="muted">{a.reason}</small></>}</td>
                      <td className="num">{naira(a.actual)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">{naira(data.preview.remaining)} would stay in your salary account.</p>
          <ErrorList errors={errors} />
          <button type="button" className="btn-primary" onClick={confirm} disabled={busy || data.preview.status === "no_active_rules"}>
            {busy ? "Splitting…" : "Confirm and split now"}
          </button>
        </>
      )}
    </article>
  );
}

// ---- Past splits (PRD FR-20)
function SplitHistory({ version }) {
  const { data, error, loading, reload } = useApi(`/api/splits?limit=10&v=${version}`);
  return (
    <article className="card">
      <h2>Split history</h2>
      {loading && <p className="muted">Loading…</p>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && data.items.length === 0 && <p className="muted state-box">No splits yet. They appear here after your salary arrives.</p>}
      {data && data.items.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th scope="col">Date</th><th scope="col" className="num">Salary</th><th scope="col" className="num">To wallets</th><th scope="col" className="num">To beneficiaries</th><th scope="col" className="num">Remaining</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id}>
                  <td><Link to={`/splits/${s.id}`}>{shortDate(s.createdAt)}</Link><br /><small className="muted">{s.trigger === "manual" ? "Run Now" : s.trigger === "auto" ? "Automatic" : "Test pay-in"}</small></td>
                  <td className="num">{naira(s.salaryKobo)}</td>
                  <td className="num">{naira(s.toWalletsKobo)}</td>
                  <td className="num">{naira(s.toBeneficiariesKobo)}{s.pendingKobo > 0 && <><br /><small className="muted">+{naira(s.pendingKobo)} pending</small></>}</td>
                  <td className="num">{naira(s.remainingKobo)}</td>
                  <td><StatusPill status={s.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

export default function Rules() {
  const [filter, setFilter] = useState("all");
  const [version, setVersion] = useState(0);
  const [errors, setErrors] = useState([]);
  const path = filter === "all" ? "/api/rules" : `/api/rules?status=${filter}`;
  const { data, error, loading, reload } = useApi(`${path}${path.includes("?") ? "&" : "?"}v=${version}`);

  async function act(rule, action) {
    setErrors([]);
    if (action === "delete" && !window.confirm(`Delete the rule "${rule.name}"? Past splits keep their records.`)) return;
    try {
      if (action === "delete") await api(`/api/rules/${rule.id}`, { method: "DELETE" });
      else await api(`/api/rules/${rule.id}/${action}`, { method: "POST" });
      setVersion((v) => v + 1);
    } catch (err) {
      setErrors(err.messages || ["That didn't work. Please try again."]);
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Split Rules</h1>
          <p className="muted">Rules run in priority order (1 first) when your salary is confirmed.</p>
        </div>
        <div className="page-actions">
          <Link to="/rules/new" className="btn-primary">+ New Rule</Link>
        </div>
      </div>

      <div className="grid-2">
        <article className="card">
          <div className="card-head wrap">
            <h2>Your rules</h2>
            <div className="segmented" role="group" aria-label="Filter rules">
              {["all", "active", "paused", "draft"].map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f[0].toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <ErrorList errors={errors} />
          {loading && <p className="muted">Loading rules…</p>}
          {error && <ErrorBox error={error} onRetry={reload} />}
          {data && data.length === 0 && (
            <p className="muted state-box">No {filter === "all" ? "" : filter} rules. <Link to="/rules/new">Create a rule</Link></p>
          )}
          {data && data.length > 0 && (
            <ul className="rule-list">
              {data.map((r) => (
                <li key={r.id}>
                  <span className="priority" aria-label={`Priority ${r.priority}`}>{r.priority}</span>
                  <div className="rule-main">
                    <strong>{r.name}</strong>
                    <span className="muted small">{ruleAmount(r)} → {r.destinationName} ({r.destinationType})</span>
                  </div>
                  <StatusPill status={r.status} />
                  <div className="rule-actions">
                    {r.status !== "active" && <button type="button" className="btn-ghost" onClick={() => act(r, "activate")}>Activate</button>}
                    {r.status === "active" && <button type="button" className="btn-ghost" onClick={() => act(r, "pause")}>Pause</button>}
                    <Link to={`/rules/${r.id}/edit`} className="btn-ghost">Edit</Link>
                    <button type="button" className="btn-ghost danger" onClick={() => act(r, "delete")}>Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>
        <RunNow onDone={() => setVersion((v) => v + 1)} />
      </div>

      <SplitHistory version={version} />
    </div>
  );
}
