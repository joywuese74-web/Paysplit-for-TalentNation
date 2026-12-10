import Modal from "./Modal";

export default function WelcomeModal({ firstName, onDashboard, onKyc }) {
  return (
    <Modal
      title={`Welcome to PaySplit, ${firstName}`}
      subtitle="Your account is confirmed. Let's personalise your profile and set up your salary partitions in under 3 minutes."
      onClose={onDashboard}
    >
      <div className="steps">
        <div className="step-card">
          <span className="step-tag">Step 1</span>
          <strong>Profile & Identity Verification</strong>
          <small>BVN or NIN, plus a quick liveness check</small>
        </div>
        <div className="step-card">
          <span className="step-tag">Step 2</span>
          <strong>Setup Checklist</strong>
          <small>Salary date, wallets and split rules</small>
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn-outline" onClick={onDashboard}>Go to Dashboard</button>
        <button type="button" className="btn-primary" onClick={onKyc}>Continue to KYC</button>
      </div>
    </Modal>
  );
}
