import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useApi } from "../hooks/useApi";
import { useAuth } from "../AuthContext";
import ErrorBox from "../components/ErrorBox";
import ErrorList from "../components/ErrorList";
import SelfieCamera from "../components/SelfieCamera";

const TEST_NUMBERS = { BVN: "22222222222", NIN: "70123456789" };

// Shown once the user is verified: their salary account (or "try again" if opening it failed)
function SalaryAccountCard({ account, method, onChange }) {
  const [idNumber, setIdNumber] = useState("");
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);

  async function retry(e) {
    e.preventDefault();
    setErrors([]);
    setBusy(true);
    try {
      await api("/api/kyc/salary-account", { method: "POST", body: { idNumber } });
      onChange();
    } catch (err) {
      setErrors(err.messages);
    } finally {
      setBusy(false);
    }
  }

  if (account?.status === "active") {
    return (
      <article className="card">
        <h2>Your salary account</h2>
        <p className="muted small">Give these details to your employer. Salary paid here is split automatically by your rules.</p>
        <dl className="details">
          <dt>Account number</dt><dd><strong className="big">{account.accountNumber}</strong></dd>
          <dt>Bank</dt><dd>{account.bankName}</dd>
          <dt>Account name</dt><dd>{account.accountName}</dd>
        </dl>
      </article>
    );
  }

  return (
    <article className="card">
      <h2>Your salary account</h2>
      {account?.status === "failed" ? (
        <form onSubmit={retry} noValidate>
          <p>We couldn't open your salary account just now. Enter your {method} again to retry. (We never store the full number.)</p>
          <label className="field">
            {method}
            <input inputMode="numeric" maxLength={11} value={idNumber}
              onChange={(e) => setIdNumber(e.target.value.replace(/\D/g, ""))} />
          </label>
          <ErrorList errors={errors} />
          <button type="submit" className="btn-primary" disabled={busy || idNumber.length !== 11}>
            {busy ? "Trying…" : "Try again"}
          </button>
        </form>
      ) : (
        <p className="muted">Your salary account is being set up.</p>
      )}
    </article>
  );
}

export default function Kyc() {
  const { reloadUser } = useAuth();
  const { data: kyc, error, loading, reload } = useApi("/api/kyc");

  const [step, setStep] = useState(1);
  const [method, setMethod] = useState("BVN");
  const [idNumber, setIdNumber] = useState("");
  const [consent, setConsent] = useState(false);
  const [foundName, setFoundName] = useState("");
  const [photo, setPhoto] = useState(null);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);

  if (loading) return <p className="page-loading">Loading…</p>;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  async function done() {
    await reloadUser();   // so the rest of the app knows KYC is approved
    reload();
  }

  // STEP 1: send the BVN/NIN
  async function submitIdentity(e) {
    e.preventDefault();
    setErrors([]);
    setBusy(true);
    try {
      const result = await api("/api/kyc/identity", { method: "POST", body: { method, idNumber } });
      if (result.status === "in_review") {   // name didn't match: a person will check it
        await done();
        return;
      }
      setFoundName(result.foundName);
      setStep(2);
    } catch (err) {
      setErrors(err.messages);
      if (err.status === 422) reload();   // a rejection changes the status
    } finally {
      setBusy(false);
    }
  }

  // STEP 2: send the selfie
  async function submitSelfie() {
    setErrors([]);
    setBusy(true);
    try {
      await api("/api/kyc/selfie", { method: "POST", body: { method, idNumber, selfieImage: photo } });
      await done();
    } catch (err) {
      setErrors(err.messages);
      if (err.status === 422 || err.status === 409) {   // rejected or out of order: start again
        setStep(1);
        setPhoto(null);
        reload();
      }
    } finally {
      setBusy(false);
    }
  }

  // ---- Already verified
  if (kyc.status === "approved") {
    return (
      <div className="narrow">
        <div className="page-head">
          <div>
            <h1>Identity verification</h1>
            <p className="muted">Verified with your {kyc.method}.</p>
          </div>
          <span className="pill pill-success">Verified</span>
        </div>
        <SalaryAccountCard account={kyc.salaryAccount} method={kyc.method} onChange={reload} />
        <p><Link to="/rules" className="btn-primary">Set up split rules</Link></p>
      </div>
    );
  }

  // ---- Name didn't match: waiting for our team
  if (kyc.status === "in_review") {
    return (
      <div className="narrow">
        <div className="page-head">
          <div>
            <h1>Identity verification</h1>
            <p className="muted">Checked with your {kyc.method}.</p>
          </div>
          <span className="pill pill-in_review">In review</span>
        </div>
        <article className="card">
          <h2>We're reviewing your details</h2>
          <p>
            The name on your {kyc.method} doesn't exactly match the name on your PaySplit account. This often happens with
            middle names, maiden names or spelling differences, so our team checks it by hand.
          </p>
          <p className="muted">This usually takes 1 working day. We'll notify you when it's done; you don't need to do anything now.</p>
        </article>
        <p><Link to="/dashboard" className="btn-outline">Back to dashboard</Link></p>
      </div>
    );
  }

  // ---- Not verified yet: the 2-step form
  return (
    <div className="narrow">
      <div className="page-head">
        <div>
          <h1>Identity verification</h1>
          <p className="muted">Required by law before we can receive and split your salary. It takes about 2 minutes.</p>
        </div>
      </div>

      <ol className="kyc-steps" aria-label="Progress">
        <li className={step === 1 ? "current" : "done"}>1. Your ID number</li>
        <li className={step === 2 ? "current" : ""}>2. Selfie</li>
      </ol>

      {kyc.reviewNote && step === 1 && <p className="form-info">{kyc.reviewNote}</p>}

      {kyc.status === "rejected" && step === 1 && (
        <p className="form-errors">
          Your last attempt wasn't successful{kyc.lastReason ? `: ${kyc.lastReason}` : "."} You can try again below.
        </p>
      )}

      {step === 1 && (
        <form className="card" onSubmit={submitIdentity} noValidate>
          <fieldset className="field">
            <legend>Verify with</legend>
            <div className="choice-row">
              {["BVN", "NIN"].map((m) => (
                <label key={m} className={`choice ${method === m ? "selected" : ""}`}>
                  <input type="radio" name="method" value={m} checked={method === m}
                    onChange={() => { setMethod(m); setIdNumber(""); }} />
                  <strong>{m}</strong>
                  <span className="muted small">{m === "BVN" ? "Bank Verification Number. Dial *565*0# to get it." : "National Identification Number, on your NIN slip or card."}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <label className="field">
            Your {method} (11 digits)
            <input inputMode="numeric" autoComplete="off" maxLength={11} value={idNumber}
              onChange={(e) => setIdNumber(e.target.value.replace(/\D/g, ""))} />
          </label>

          {kyc.sandbox && (
            <p className="form-info">
              Test mode: use the test {method} <strong>{TEST_NUMBERS[method]}</strong>.{" "}
              <button type="button" className="link" onClick={() => setIdNumber(TEST_NUMBERS[method])}>Fill it in</button>
            </p>
          )}

          <label className="checkbox consent">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            I agree that PaySplit may check my {method} and selfie with its verification partner. We keep only the last 4 digits.
          </label>

          <ErrorList errors={errors} />
          <button type="submit" className="btn-primary btn-block" disabled={busy || idNumber.length !== 11 || !consent}>
            {busy ? "Checking…" : "Continue"}
          </button>
        </form>
      )}

      {step === 2 && (
        <div className="card">
          <p className="form-info">
            We found this {method} record: <strong>{foundName}</strong>
            {kyc.sandbox && " (Test mode: this is a made-up test person.)"}
          </p>
          <h2>Take a selfie</h2>
          <p className="muted small">We compare it with the photo on your {method} record to make sure it's really you.</p>
          <SelfieCamera photo={photo} onPhoto={setPhoto} />
          <ErrorList errors={errors} />
          <div className="modal-actions">
            <button type="button" className="btn-outline" onClick={() => { setStep(1); setPhoto(null); setErrors([]); }}>Back</button>
            <button type="button" className="btn-primary" disabled={busy || !photo} onClick={submitSelfie}>
              {busy ? "Verifying…" : "Verify me"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
