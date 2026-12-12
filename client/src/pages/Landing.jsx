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

function PhoneIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="6" y="2" width="12" height="20" rx="3" />
      <path d="M10.5 18.5h3" strokeLinecap="round" />
    </svg>
  );
}

function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mode = params.get("auth");   // signup | verify | login | forgot | welcome | null
  const [pendingEmail, setPendingEmail] = useState(() => sessionStorage.getItem(PENDING_KEY) || "");
  const [forgotEmail, setForgotEmail] = useState("");   // carried from the login pop-up to "Forgot password"

  const open = (m) => setParams(m ? { auth: m } : {});
  const close = () => open(null);
  const rememberEmail = (email) => {
    sessionStorage.setItem(PENDING_KEY, email);
    setPendingEmail(email);
  };

  return (
    <div className="landing">
      {/* The first screen: nav + headline over the laptop scene (matches the Figma) */}
      <div className="landing-top">
        <header className="nav">
          <a href="/" className="brand"><Logo /> <span>Paysplit</span></a>
          <nav aria-label="Main" className="nav-links">
            <a href="#about">About PaySplit</a>
            <a href="#about">Blog</a>
            <a href="#contact">Contact</a>
          </nav>
          <div className="nav-actions">
            {user ? (
              <button className="btn-primary" onClick={() => navigate("/dashboard")}>Go to Dashboard <Arrow /></button>
            ) : (
              <>
                <button className="nav-login" onClick={() => open("login")}>Login <Arrow /></button>
                <button className="btn-primary" onClick={() => open("signup")}>Get Started <Arrow /></button>
              </>
            )}
          </div>
        </header>

        <section className="hero">
          <h1>
            <span>We automate</span> <span>salary partitions</span> <span>that ignite</span> <span>financial clarity.</span>
          </h1>
          {/* The mobile apps don't exist yet, so these are labels, not links */}
          <div className="store-badges" aria-label="Mobile apps coming soon">
            <span className="store-badge"><PhoneIcon /><span><small>Coming soon on the</small>App Store</span></span>
            <span className="store-badge"><PhoneIcon /><span><small>Coming soon on</small>Google Play</span></span>
          </div>
          <p className="sr-only">Illustration: the PaySplit dashboard open on a laptop.</p>
        </section>
      </div>

      <main>
        <section id="about" className="about">
          <h2>How PaySplit works</h2>
          <ol className="how-steps">
            <li><strong>Get your salary account.</strong> Verify your identity and receive a dedicated account for your employer.</li>
            <li><strong>Set your rules.</strong> Send fixed amounts or percentages to wallets and the people you support, in priority order.</li>
            <li><strong>Relax on payday.</strong> When your salary is confirmed, PaySplit splits it and records every naira.</li>
          </ol>
        </section>

        <footer id="contact" className="landing-footer">
          <p>© {new Date().getFullYear()} PaySplit · Built for the Talent Nation Build Practical · Sandbox only: no real money moves.</p>
        </footer>
      </main>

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
