// "Sign out of Paysplit?" (Figma). Cancel keeps you logged in.
export default function SignOutConfirm({ onCancel, onConfirm }) {
  return (
    <div className="signout">
      <strong>Sign out of Paysplit?</strong>
      <p className="muted small">If you sign out, you'll need to sign in again to access your account.</p>
      <div className="pc-actions">
        <button type="button" className="btn-outline" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" onClick={onConfirm}>Sign out</button>
      </div>
    </div>
  );
}
