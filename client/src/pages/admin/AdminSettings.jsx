import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../AuthContext";
import ChangePasswordModal from "../../components/ChangePasswordModal";
import { shortDate } from "../../format";

// Admin Settings (Figma): the admin's own account, change password, sign out
export default function AdminSettings() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [changing, setChanging] = useState(false);
  const [notice, setNotice] = useState("");

  return (
    <div className="narrow">
      <div className="page-head"><div><h1>Settings</h1><p className="muted">Your admin account.</p></div></div>
      {notice && <p className="form-success" role="status">{notice}</p>}
      <article className="card">
        <h2 className="card-title">Account</h2>
        <dl className="pc-details">
          <dt>Name</dt><dd>{user.firstName} {user.lastName}</dd>
          <dt>Email</dt><dd>{user.email}</dd>
          <dt>Role</dt><dd>Admin</dd>
        </dl>
      </article>
      <article className="card">
        <h2 className="card-title">Security</h2>
        <ul className="setting-list">
          <li>
            <span><strong>Password</strong><small className="muted">{user.passwordChangedAt ? `Last changed ${shortDate(user.passwordChangedAt)}` : "Use a strong password only you know."}</small></span>
            <button type="button" className="btn-outline btn-sm" onClick={() => setChanging(true)}>Change password</button>
          </li>
          <li>
            <span><strong>Sign out</strong><small className="muted">End your admin session on this device.</small></span>
            <button type="button" className="btn-outline btn-sm danger" onClick={() => { logout(); navigate("/admin/login"); }}>Sign Out</button>
          </li>
        </ul>
      </article>
      {changing && (
        <ChangePasswordModal onClose={() => setChanging(false)}
          onChanged={() => { setChanging(false); setNotice("Your password has been changed."); }} />
      )}
    </div>
  );
}
