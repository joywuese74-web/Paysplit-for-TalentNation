import { useState } from "react";
import { api } from "../api";
import { useApi } from "../hooks/useApi";
import { naira, shortDate, typeLabel } from "../format";
import StatusPill from "../components/StatusPill";
import ErrorBox from "../components/ErrorBox";

const TYPES = [["", "All types"], ["salary_in", "Salary received"], ["wallet_allocation", "Wallet allocation"], ["beneficiary_transfer", "Beneficiary transfer"]];
const STATUSES = [["", "All statuses"], ["success", "Success"], ["pending", "Pending"], ["awaiting_otp", "Needs code"], ["failed", "Failed"], ["retrying", "Retrying"]];

// Turn rows into a CSV file and download it
function downloadCsv(rows, filename) {
  const header = ["Reference", "Date", "Type", "Description", "From", "To", "Status", "Amount (NGN)"];
  const escape = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [header, ...rows.map((t) => [
    t.reference, new Date(t.createdAt).toISOString(), typeLabel(t.type), t.description, t.from, t.to, t.status, (t.amountKobo / 100).toFixed(2),
  ])].map((r) => r.map(escape).join(","));
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Transactions() {
  const [filters, setFilters] = useState({ type: "", status: "", from: "", to: "", search: "" });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  const query = new URLSearchParams({ page: String(page), limit: "20" });
  Object.entries(applied).forEach(([k, v]) => v && query.set(k, v));
  const { data, error, loading, reload } = useApi(`/api/transactions?${query}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  const update = (field) => (e) => setFilters({ ...filters, [field]: e.target.value });

  async function exportCsv() {
    setExporting(true);
    try {
      const all = [];
      for (let p = 1; p <= 40; p++) {   // up to 2,000 rows
        const q = new URLSearchParams(query);
        q.set("page", String(p));
        q.set("limit", "50");
        const res = await api(`/api/transactions?${q}`);
        all.push(...res.items);
        if (all.length >= res.total) break;
      }
      downloadCsv(all, `paysplit-statement-${new Date().toISOString().slice(0, 10)}.csv`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Transactions</h1>
          <p className="muted">Every movement of your salary, from the ledger.</p>
        </div>
        <div className="page-actions no-print">
          <button type="button" className="btn-outline" onClick={exportCsv} disabled={exporting}>{exporting ? "Preparing…" : "Download CSV"}</button>
          <button type="button" className="btn-outline" onClick={() => window.print()}>Print / Save PDF</button>
        </div>
      </div>

      <form className="card filters no-print" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(filters); }}>
        <label className="field"><span>Type</span>
          <select value={filters.type} onChange={update("type")}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="field"><span>Status</span>
          <select value={filters.status} onChange={update("status")}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="field"><span>From</span><input type="date" value={filters.from} onChange={update("from")} /></label>
        <label className="field"><span>To</span><input type="date" value={filters.to} onChange={update("to")} /></label>
        <label className="field"><span>Search</span><input value={filters.search} onChange={update("search")} placeholder="Description or reference" /></label>
        <button type="submit" className="btn-primary">Apply</button>
      </form>

      <article className="card">
        {loading && <p className="muted">Loading transactions…</p>}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && data.items.length === 0 && <p className="muted state-box">No transactions match these filters.</p>}
        {data && data.items.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th scope="col">Date</th><th scope="col">Description</th><th scope="col">Type</th><th scope="col">From → To</th><th scope="col">Status</th><th scope="col" className="num">Amount</th></tr>
              </thead>
              <tbody>
                {data.items.map((t) => (
                  <tr key={t.id}>
                    <td>{shortDate(t.createdAt)}</td>
                    <td>{t.description}<br /><small className="muted ref">{t.reference}</small></td>
                    <td>{typeLabel(t.type)}</td>
                    <td>{t.from} → {t.to}</td>
                    <td><StatusPill status={t.status} /></td>
                    <td className={`num ${t.type === "salary_in" ? "good" : ""}`}>{t.type === "salary_in" ? "+" : "−"}{naira(t.amountKobo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && (
          <div className="card-foot no-print">
            <small className="muted">Page {data.page} of {pages} · {data.total} transactions</small>
            <div className="pager">
              <button type="button" className="btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Previous</button>
              <button type="button" className="btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next ›</button>
            </div>
          </div>
        )}
      </article>
    </div>
  );
}
