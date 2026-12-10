import { useEffect, useRef, useState } from "react";
import Modal from "./Modal";
import ErrorList from "./ErrorList";
import { useAuth } from "../AuthContext";

const LENGTH = 6;

export default function VerifyModal({ email, onClose, onVerified }) {
  const { verifyEmail, resendCode } = useAuth();
  const [digits, setDigits] = useState(Array(LENGTH).fill(""));
  const [errors, setErrors] = useState([]);
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);   // seconds until "resend" is allowed again
  const boxes = useRef([]);

  // Count the resend cooldown down, one second at a time
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function setDigit(i, value) {
    const d = value.replace(/\D/g, "").slice(-1);   // keep one digit only
    const next = [...digits];
    next[i] = d;
    setDigits(next);
    if (d && i < LENGTH - 1) boxes.current[i + 1]?.focus();   // jump forward
  }

  function handleKeyDown(i, e) {
    if (e.key === "Backspace" && !digits[i] && i > 0) boxes.current[i - 1]?.focus();   // jump back
  }

  function handlePaste(e) {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, LENGTH);
    if (!pasted) return;
    e.preventDefault();
    setDigits(Array.from({ length: LENGTH }, (_, i) => pasted[i] || ""));
    boxes.current[Math.min(pasted.length, LENGTH - 1)]?.focus();
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const code = digits.join("");
    if (code.length !== LENGTH) return setErrors(["Enter all 6 digits of the code."]);
    setErrors([]);
    setBusy(true);
    try {
      await verifyEmail(email, code);
      onVerified();
    } catch (err) {
      setErrors(err.messages || ["Something went wrong. Please try again."]);
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setErrors([]);
    try {
      const res = await resendCode(email);
      setInfo(res.message);
      setCooldown(60);
    } catch (err) {
      setErrors(err.messages || ["Couldn't resend the code."]);
    }
  }

  return (
    <Modal title="Please check your email" subtitle={`We've sent a code to ${email}`} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="otp" onPaste={handlePaste}>
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => (boxes.current[i] = el)}
              value={d}
              onChange={(e) => setDigit(i, e.target.value)}
              onKeyDown={(e) => handleKeyDown(i, e)}
              inputMode="numeric"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              maxLength={1}
              aria-label={`Digit ${i + 1} of ${LENGTH}`}
            />
          ))}
        </div>
        <p className="field-hint center">
          Didn't get a code?{" "}
          <button type="button" className="link" onClick={handleResend} disabled={cooldown > 0}>
            {cooldown > 0 ? `Resend in ${cooldown}s` : "Click to resend"}
          </button>
          <br />Can't find it? Check your Spam folder.
        </p>
        {info && <p className="form-info" role="status">{info}</p>}
        <ErrorList errors={errors} />
        <button type="submit" className="btn-primary btn-block" disabled={busy}>{busy ? "Verifying…" : "Verify email"}</button>
      </form>
    </Modal>
  );
}
