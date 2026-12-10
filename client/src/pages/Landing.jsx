import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../AuthContext";
import Logo from "../components/Logo";
import SignupModal from "../components/SignupModal";
import VerifyModal from "../components/VerifyModal";
import LoginModal from "../components/LoginModal";
import WelcomeModal from "../components/WelcomeModal";

const PENDING_KEY = "paysplit_pending_email";

export default function Landing() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mode = params.get("auth");   // signup | verify | login | welcome | null
  const [pendingEmail, setPendingEmail] = useState(() => sessionStorage.getItem(PENDING_KEY) || "");
  const [imageOk, setImageOk] = useState(true);

  const open = (m) => setParams(m ? { auth: m } : {});
  const close = () => open(null);
  const rememberEmail = (email) => {
    sessionStorage.setItem(PENDING_KEY, email);
    setPendingEmail(email);
  };

  return (
    <div className="landing">
      <header className="nav">
        <a href="/" className="brand"><Logo /> <span>Paysplit</span></a>
        <nav aria-label="Main" className="nav-links">
          <a href="#about">About PaySplit</a>
          <a href="#about">Blog</a>
          <a href="#contact">Contact</a>
        </nav>
        <div className="nav-actions">
          {user ? (
            <button className="btn-primary" onClick={() => navigate("/dashboard")}>Go to Dashboard →</button>
          ) : (
            <>
              <button className="nav-login" onClick={() => open("login")}>Login →</button>
              <button className="btn-primary" onClick={() => open("signup")}>Get Started →</button>
            </>
          )}
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-text">
            <h1>We automate salary partitions that ignite financial clarity.</h1>
            <div className="store-badges" aria-label="Mobile apps coming soon">
              <span className="store-badge"><small>Coming soon on the</small>App Store</span>
              <span className="store-badge"><small>Coming soon on</small>Google Play</span>
            </div>
          </div>
          <div className="hero-visual">
            {imageOk ? (
              <img src="/hero-laptop.png" alt="The PaySplit dashboard shown on a laptop" onError={() => setImageOk(false)} />
            ) : (
              <div className="hero-mock" aria-hidden="true">
                <div className="mock-bar" />
                <div className="mock-cards"><span /><span /><span /><span /></div>
                <div className="mock-chart" />
              </div>
            )}
          </div>
        </section>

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
        />
      )}
      {mode === "welcome" && user && (
        <WelcomeModal firstName={user.firstName} onDashboard={() => navigate("/dashboard")} onKyc={() => navigate("/kyc")} />
      )}
    </div>
  );
}
