import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../AuthContext";
import Logo from "../components/Logo";
import SignupModal from "../components/SignupModal";
import VerifyModal from "../components/VerifyModal";
import LoginModal from "../components/LoginModal";
import ForgotPasswordModal from "../components/ForgotPasswordModal";
import WelcomeModal from "../components/WelcomeModal";

const PENDING_KEY = "paysplit_pending_email";
const THEME_KEY = "paysplit_landing_theme";

function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
    </svg>
  );
}

function WavesIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="lp-waves">
      <path d="M8.5 8.5a5 5 0 0 1 0 7M12 6a8.5 8.5 0 0 1 0 12M15.5 3.5a12 12 0 0 1 0 17" />
    </svg>
  );
}

// The light/dark choice is remembered on this browser (localStorage can be blocked, so it's wrapped)
function savedTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

// The three cards along the bottom of the first screen (positions measured from the Figma).
// They show what PaySplit really gives you: a salary ACCOUNT and wallets (no bank card number).
function HeroCards() {
  return (
    <div className="lp-cards" aria-hidden="true">
      <div className="lp-card side left">
        <div className="lp-card-top"><Logo color="#fff" /><span>Paysplit</span></div>
        <div className="lp-card-body"><small>Savings wallet</small><strong>₦90,000</strong></div>
      </div>
      <div className="lp-card side right">
        <div className="lp-card-top"><span className="spacer" /><WavesIcon /></div>
        <div className="lp-card-body"><small>Rent wallet</small><strong>₦135,000</strong></div>
      </div>
      <div className="lp-card main">
        <div className="lp-card-top"><Logo color="#0b0f19" /><span>Paysplit</span><WavesIcon /></div>
        <div className="lp-card-body">
          <small>Salary Account Number</small>
          <strong className="lp-card-number">4006 8176 19</strong>
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  ["Get verified", "Confirm your identity with your BVN or NIN and a quick selfie. You get a dedicated salary account in minutes."],
  ["Set your rules", "Decide where your salary goes: fixed amounts or percentages to wallets and the people you pay, in priority order."],
  ["Get paid, split automatically", "The moment your salary is confirmed, PaySplit shares it out by your rules and records every naira."],
];

const FEATURES = [
  ["Dedicated salary account", "Give your employer one account number. Everything that lands there is split for you."],
  ["Rules with priorities", "Rent first, then savings, then family. If money runs short, lower priorities wait; nothing is half-paid."],
  ["Wallets with goals", "Put money aside for rent, emergencies or travel, and watch each goal fill up every payday."],
  ["Pay the people you support", "Send to any Nigerian bank account. The bank confirms the name before anything is saved."],
  ["Every naira accounted for", "A double-entry ledger means every movement balances, with a receipt for each transfer."],
  ["Always in control", "Pause a rule, move money back to your salary account or send from a wallet whenever you need."],
];

export default function Landing() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mode = params.get("auth");   // signup | verify | login | forgot | welcome | null
  const [pendingEmail, setPendingEmail] = useState(() => sessionStorage.getItem(PENDING_KEY) || "");
  const [forgotEmail, setForgotEmail] = useState("");   // carried from the login pop-up to "Forgot password"
  const [theme, setTheme] = useState(savedTheme);

  const open = (m) => setParams(m ? { auth: m } : {});
  const close = () => open(null);
  const rememberEmail = (email) => {
    sessionStorage.setItem(PENDING_KEY, email);
    setPendingEmail(email);
  };

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* not saved; still switches for now */ }
  }

  const getStarted = () => (user ? navigate("/dashboard") : open("signup"));

  return (
    <div className="lp" data-theme={theme}>
      {/* FIRST SCREEN: laid out exactly like the Figma frame. Everything inside .lp-stage is placed
          in % of the stage, and the stage keeps the Figma's shape, so it looks the same on any laptop. */}
      <div className="lp-first">
        <div className="lp-stage">
          <div className="lp-glow blue" aria-hidden="true" />
          <div className="lp-glow dark" aria-hidden="true" />
          <div className="lp-glow sheen" aria-hidden="true" />

          <header className="lp-nav">
            <a href="/" className="lp-brand"><Logo /> <span>Paysplit</span></a>
            <nav aria-label="Main" className="lp-links">
              <a href="/" aria-current="page">Home</a>
              <a href="#how">How it works</a>
              <a href="#features">Features</a>
              <a href="#security">Security</a>
            </nav>
            <div className="lp-actions">
              <button type="button" className="lp-theme" onClick={toggleTheme}
                aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
                {theme === "dark" ? <SunIcon /> : <MoonIcon />}
              </button>
              <button type="button" className="lp-btn" onClick={getStarted}>{user ? "Dashboard" : "Get Started"} <Arrow /></button>
            </div>
          </header>

          <section className="lp-hero">
            <h1>Manage Your Finances<br />Easier Than Ever</h1>
            <p>Get a dedicated salary account. The moment your salary lands, PaySplit shares it into your wallets and bills automatically, by your rules.</p>
            <div className="lp-hero-actions">
              <button type="button" className="lp-btn" onClick={getStarted}>{user ? "Go to Dashboard" : "Get Started"} <Arrow /></button>
              {!user && <button type="button" className="lp-link" onClick={() => open("login")}>Login <Arrow /></button>}
            </div>
          </section>

          <HeroCards />
        </div>
      </div>

      <main>
        <section id="how" className="lp-section">
          <p className="lp-eyebrow">How it works</p>
          <h2>Three steps to a calmer payday</h2>
          <ol className="lp-steps">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <span className="lp-step-num">{i + 1}</span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className="lp-section">
          <p className="lp-eyebrow">Features</p>
          <h2>Everything your salary needs</h2>
          <ul className="lp-features">
            {FEATURES.map(([title, text]) => (
              <li key={title}><h3>{title}</h3><p>{text}</p></li>
            ))}
          </ul>
        </section>

        <section id="security" className="lp-section lp-security">
          <div>
            <p className="lp-eyebrow">Security</p>
            <h2>Built with care for your money</h2>
            <p>PaySplit runs on regulated partners for identity checks and payments. This build uses their sandbox, so no real money moves.</p>
          </div>
          <ul className="lp-checks">
            <li>We keep only the last 4 digits of your BVN or NIN</li>
            <li>Payment messages are checked with a digital signature before we act on them</li>
            <li>Account numbers are masked unless you choose to show them</li>
            <li>Every action on your money is written to an audit log</li>
          </ul>
        </section>

        <section className="lp-cta">
          <h2>Ready for your next payday?</h2>
          <button type="button" className="lp-btn" onClick={getStarted}>{user ? "Go to Dashboard" : "Create your account"} <Arrow /></button>
        </section>
      </main>

      <footer className="lp-footer">
        <a href="/" className="lp-brand small"><Logo size={20} /> <span>Paysplit</span></a>
        <p>© {new Date().getFullYear()} PaySplit · Built for the Talent Nation Build Practical · Sandbox only: no real money moves.</p>
      </footer>

      {mode === "signup" && (
        <SignupModal
          onClose={close}
          onSwitchToLogin={() => open("login")}
          onDone={(email) => { rememberEmail(email); open("verify"); }}
        />
      )}
      {mode === "verify" && pendingEmail && (
        <VerifyModal email={pendingEmail} onClose={close} onVerified={() => { sessionStorage.removeItem(PENDING_KEY); open("welcome"); }} />
      )}
      {mode === "login" && (
        <LoginModal
          onClose={close}
          onSwitchToSignup={() => open("signup")}
          onLoggedIn={() => navigate("/dashboard")}
          onNeedsVerification={(email) => { rememberEmail(email); open("verify"); }}
          onForgotPassword={(email) => { setForgotEmail(email); open("forgot"); }}
        />
      )}
      {mode === "forgot" && (
        <ForgotPasswordModal
          initialEmail={forgotEmail}
          onClose={close}
          onBackToLogin={() => open("login")}
          onDone={() => navigate("/dashboard")}
        />
      )}
      {mode === "welcome" && user && (
        <WelcomeModal firstName={user.firstName} onDashboard={() => navigate("/dashboard")} onKyc={() => navigate("/kyc")} />
      )}
    </div>
  );
}
