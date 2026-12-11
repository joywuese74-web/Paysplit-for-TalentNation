import { useState } from "react";
import { api } from "../api";
import { useApi } from "../hooks/useApi";
import { naira, shortDate } from "../format";
import StatusPill from "./StatusPill";
import ErrorBox from "./ErrorBox";
import ErrorList from "./ErrorList";
import OtpForm from "./OtpForm";

// Money sent OUT of PaySplit (from wallets and from salary splits), with its live status
export default function TransferList({ walletId, refreshKey = 0, title = "Outgoing transfers" }) {
  const path = `/api/transfers${walletId ? `?walletId=${walletId}` : ""}${refreshKey ? `${walletId ? "&" : "?"}r=${refreshKey}` : ""}`;
  const { data, error, loading, reload } = useApi(path);
  const [busyId, setBusyId] = useState(null);
  const [openOtp, setOpenOtp] = useState(null);
  const [errors, setErrors] = useState([]);

  async function checkStatus(id) {
    setErrors([]);
    setBusyId(id);
    try {
      await api(`/api/transfers/${id}/refresh`, { method: "POST" });
      reload();
    } catch (err) {
      setErrors(err.messages);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <article className="card transfers-card">
      <div className="card-head">
        <h2>{title}</h2>
        <button type="button" className="btn-ghost" onClick={reload}>Refresh</button>
      </div>
      {loading && <p className="muted">Loading…</p>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && data.length === 0 && <p className="muted state-box">No money has been sent out yet.</p>}
      {data && data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>To</th><th>From</th><th>Date</th><th>Status</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>
              {data.map((t) => (
                <tr key={t.id}>
                  <td>
                    <strong>{t.beneficiary.name}</strong><br />
                    <span className="muted small">{t.beneficiary.bankName} {t.beneficiary.accountNumberMasked}</span>
                  </td>
                  <td className="small">{t.source === "wallet" ? t.walletName : `Salary split (${t.ruleName})`}</td>
                  <td>{shortDate(t.createdAt)}</td>
                  <td>
                    <StatusPill status={t.status} />
                    {t.status === "failed" && <div className="muted tiny">Returned · {t.failureReason}</div>}
                  </td>
                  <td className="num">−{naira(t.amountKobo)}</td>
                  <td className="num">
                    {t.status === "awaiting_otp" && (
                      <button type="button" className="link" onClick={() => setOpenOtp(openOtp === t.id ? null : t.id)}>Enter code</button>
                    )}
                    {["pending", "retrying"].includes(t.status) && (
                      <button type="button" className="link" disabled={busyId === t.id} onClick={() => checkStatus(t.id)}>
                        {busyId === t.id ? "Checking…" : "Check status"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {openOtp && <OtpForm transferId={openOtp} onDone={() => { setOpenOtp(null); reload(); }} />}
      <ErrorList errors={errors} />
    </article>
  );
}
