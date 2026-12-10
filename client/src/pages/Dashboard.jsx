import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine, PieChart, Pie, Cell, Legend } from "recharts";
import { useAuth } from "../AuthContext";
import { useApi } from "../hooks/useApi";
import { naira, shortDate, calendarDate, greeting, longToday, maskAccount, typeLabel } from "../format";
import StatusPill from "../components/StatusPill";

const CATEGORY_COLOURS = {
  Savings: "#16a34a", Emergency: "#ea580c", Rent: "#0b9cf5", Bills: "#9333ea",
  Education: "#0d9488", Travel: "#db2777", Investment: "#7c3aed", Other: "#64748b",
};

function ErrorBox({ error, onRetry }) {
  return (
    <div className="state-box" role="alert">
      <p>{error?.messages?.join(" ") || "Couldn't load this section."}</p>
      <button type="button" className="btn-outline" onClick={onRetry}>Try again</button>
    </div>
  );
}

// ---- The four cards across the top
function SummaryCards({ d, hidden, onToggleHidden }) {
  const money = (kobo) => (hidden ? "₦ ••••••" : naira(kobo));
  const percentOfSalary = d.salaryReceivedThisMonthKobo > 0
    ? Math.round((d.allocatedThisMonthKobo * 100) / d.salaryReceivedThisMonthKobo)
    : null;

  return (
    <section className="cards" aria-label="Summary">
      <article className="card">
        <div className="card-head">
          <h2>Salary Account Balance</h2>
          <button type="button" className="icon-btn" onClick={onToggleHidden} aria-pressed={hidden}
            aria-label={hidden ? "Show balances" : "Hide balances"}>{hidden ? "Show" : "Hide"}</button>
        </div>
        <p className="big">{money(d.salaryBalanceKobo)}</p>
        <p className="muted small">
          {d.salaryAccount
            ? `${maskAccount(d.salaryAccount.accountNumber)} · ${d.salaryAccount.bankName}`
            : "Salary account not set up yet"}
        </p>
      </article>

      <article className="card">
        <h2>Split Allocation</h2>
        <p className="big">{money(d.allocatedThisMonthKobo)}</p>
        <p className="muted small">
          {d.activeRules} active rule{d.activeRules === 1 ? "" : "s"}
          {percentOfSalary !== null && <> · <span className="good">{percentOfSalary}% of salary</span></>}
        </p>
        {d.pendingThisMonthKobo > 0 && <p className="muted small">{naira(d.pendingThisMonthKobo)} pending</p>}
      </article>

      <article className="card">
        <h2>Total in Wallets</h2>
        <p className="big">{money(d.walletsTotalKobo)}</p>
        <p className="muted small">{d.walletsCount} active wallet{d.walletsCount === 1 ? "" : "s"}</p>
      </article>

      <article className="card">
        <h2>Expected Next Salary</h2>
        <p className="big">{calendarDate(d.nextExpectedSalaryDate) || "Not set"}</p>
        <p className="muted small">
          This month:{" "}
          {d.salaryStatusThisMonth === "received"
            ? <span className="good">Salary received</span>
            : <span className="bad">Salary awaited</span>}
        </p>
        <p className="muted tiny">The expected date is an estimate; splits only run after salary is confirmed.</p>
      </article>
    </section>
  );
}

// ---- Bar chart: money to wallets (up) vs to beneficiaries (down), per month
function CashFlowChart({ d }) {
  const { data, error, loading, reload } = useApi("/api/dashboard/cashflow");
  const rows = (data || []).map((r) => ({
    month: r.month,
    Wallets: r.walletsKobo / 100,
    Beneficiaries: -r.beneficiariesKobo / 100,
  }));
  const empty = rows.every((r) => r.Wallets === 0 && r.Beneficiaries === 0);

  return (
    <article className="card chart-card">
      <div className="card-head">
        <div>
          <h2>Salary Allocation & Split Cash Flow</h2>
          <p className="big">{naira(d.salaryReceivedThisMonthKobo)}</p>
          <p className="muted small">
            received this month
            {d.changeFromLastMonthPercent !== null && (
              <span className={d.changeFromLastMonthPercent >= 0 ? "good" : "bad"}>
                {" "}{d.changeFromLastMonthPercent >= 0 ? "+" : ""}{d.changeFromLastMonthPercent}% from last month
              </span>
            )}
          </p>
        </div>
      </div>
      {loading && <p className="muted">Loading chart…</p>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && empty && <p className="muted state-box">No splits yet. Your monthly cash flow will appear here.</p>}
      {!loading && !error && !empty && (
        <div className="chart" role="img" aria-label="Monthly money sent to wallets and to beneficiaries">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={rows} stackOffset="sign">
              <XAxis dataKey="month" tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(v) => naira(v * 100, { compact: true })} tickLine={false} axisLine={false} width={70} />
              <Tooltip formatter={(v, name) => [naira(Math.abs(v) * 100), name]} />
              <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="4 4" />
              <Legend />
              <Bar dataKey="Wallets" stackId="a" fill="#0b9cf5" radius={[6, 6, 0, 0]} />
              <Bar dataKey="Beneficiaries" stackId="a" fill="#0f172a" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </article>
  );
}

// ---- Donut: this month's salary split into remaining / wallets / beneficiaries
function SalaryPartition({ d }) {
  const remaining = Math.max(0, d.salaryReceivedThisMonthKobo - d.toWalletsThisMonthKobo - d.toBeneficiariesThisMonthKobo);
  const parts = [
    { name: "Remaining", value: remaining, colour: "#e2e8f0" },
    { name: "Wallets", value: d.toWalletsThisMonthKobo, colour: "#0b9cf5" },
    { name: "Beneficiaries", value: d.toBeneficiariesThisMonthKobo, colour: "#0f172a" },
  ];
  const leftPercent = d.salaryReceivedThisMonthKobo > 0 ? Math.round((remaining * 100) / d.salaryReceivedThisMonthKobo) : 0;

  return (
    <article className="card">
      <div className="card-head">
        <h2>Salary Partition</h2>
        <Link to="/rules" className="small">See rules ›</Link>
      </div>
      {d.salaryReceivedThisMonthKobo === 0 ? (
        <p className="muted state-box">No salary received this month yet.</p>
      ) : (
        <>
          <div className="donut" role="img" aria-label={`Salary remaining ${naira(remaining)}, ${leftPercent}% left`}>
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={parts} dataKey="value" innerRadius={62} outerRadius={82} startAngle={90} endAngle={-270} stroke="none">
                  {parts.map((p) => <Cell key={p.name} fill={p.colour} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="donut-center">
              <small>Salary Remaining</small>
              <strong>{naira(remaining)}</strong>
              <small className="good">{leftPercent}% left</small>
            </div>
          </div>
          <div className="partition-legend">
            <div><span className="dot" style={{ background: "#0b9cf5" }} /> {naira(d.toWalletsThisMonthKobo)} <small>Wallets</small></div>
            <div><span className="dot" style={{ background: "#0f172a" }} /> {naira(d.toBeneficiariesThisMonthKobo)} <small>Beneficiaries</small></div>
          </div>
        </>
      )}
    </article>
  );
}

// ---- Recent activity table with tabs and search
function RecentActivity() {
  const [tab, setTab] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");

  const params = new URLSearchParams({ limit: "5" });
  if (tab === "wallets") params.set("type", "wallet_allocation");
  if (tab === "beneficiaries") params.set("type", "beneficiary_transfer");
  if (search) params.set("search", search);
  const { data, error, loading, reload } = useApi(`/api/transactions?${params}`);

  return (
    <article className="card activity">
      <div className="card-head wrap">
        <h2>Recent Activity & Splits</h2>
        <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); setSearch(searchText.trim()); }}>
          <label className="sr-only" htmlFor="activity-search">Search activity</label>
          <input id="activity-search" placeholder="Search" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
        </form>
        <div className="segmented" role="group" aria-label="Filter activity">
          {[["all", "All Transactions"], ["wallets", "Wallets"], ["beneficiaries", "Beneficiaries"]].map(([key, label]) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>
          ))}
        </div>
      </div>

      {loading && <p className="muted">Loading activity…</p>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && data.items.length === 0 && <p className="muted state-box">No transactions yet.</p>}
      {!loading && !error && data.items.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th scope="col">Destination / Rule</th><th scope="col">Category</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col" className="num">Amount</th></tr>
            </thead>
            <tbody>
              {data.items.map((t) => (
                <tr key={t.id}>
                  <td>{t.description}<br /><small className="muted">{t.from} → {t.to}</small></td>
                  <td>{typeLabel(t.type)}</td>
                  <td>{shortDate(t.createdAt)}</td>
                  <td><StatusPill status={t.status} /></td>
                  <td className={`num ${t.type === "salary_in" ? "good" : ""}`}>{t.type === "salary_in" ? "+" : "−"}{naira(t.amountKobo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="card-foot">
        {data && <small className="muted">Showing {data.items.length} of {data.total} activity entries</small>}
        <Link to="/transactions" className="small">View Full Ledger ›</Link>
      </div>
    </article>
  );
}

// ---- Wallets panel
function WalletsPanel() {
  const { data, error, loading, reload } = useApi("/api/wallets");
  return (
    <article className="card">
      <div className="card-head">
        <h2>Wallets</h2>
        <Link to="/wallets" className="small">All ›</Link>
      </div>
      {loading && <p className="muted">Loading wallets…</p>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && data.length === 0 && (
        <p className="muted state-box">No wallets yet. <Link to="/wallets">Create your first wallet</Link></p>
      )}
      {!loading && !error && data.length > 0 && (
        <ul className="wallet-list">
          {data.map((w) => (
            <li key={w.id} style={{ "--accent": CATEGORY_COLOURS[w.category] || "#64748b" }}>
              <span className="wallet-icon" aria-hidden="true">{w.name[0]}</span>
              <span><strong>{w.name}</strong><br /><small className="muted">{w.category}</small></span>
              <span className="num">{naira(w.balanceKobo)}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(false);
  const { data: d, error, loading, reload } = useApi("/api/dashboard");

  return (
    <div className="dashboard">
      <div className="page-head">
        <div>
          <h1>{greeting()}, {user.firstName}!</h1>
          <p className="muted">{longToday()}</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn-outline" onClick={() => navigate("/transactions")}>Export</button>
          <button type="button" className="btn-primary" onClick={() => navigate("/wallets?new=1")}>+ Create Wallet</button>
        </div>
      </div>

      {loading && <p className="page-loading">Loading your dashboard…</p>}
      {error && <ErrorBox error={error} onRetry={reload} />}

      {d && (
        <>
          {d.setupPrompts.length > 0 && (
            <section className="setup" aria-label="Finish setting up">
              <strong>Finish setting up</strong>
              <ul>{d.setupPrompts.map((p) => <li key={p}>{p}</li>)}</ul>
              {d.kycStatus !== "approved" && <Link to="/kyc" className="btn-primary">Verify identity</Link>}
            </section>
          )}

          <SummaryCards d={d} hidden={hidden} onToggleHidden={() => setHidden(!hidden)} />

          <div className="grid-2">
            <CashFlowChart d={d} />
            <SalaryPartition d={d} />
          </div>

          <div className="grid-2">
            <RecentActivity />
            <WalletsPanel />
          </div>
        </>
      )}
    </div>
  );
}
