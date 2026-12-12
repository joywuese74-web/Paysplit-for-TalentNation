import { useState } from "react";
import { Navigate, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import Logo from "./Logo";
import Popover from "./Popover";
import SignOutConfirm from "./SignOutConfirm";

// The frame around every admin page: a sidebar on the left, the page on the right.
// Only admins get in; everyone else is sent to the admin sign-in page.
export default function AdminLayout() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);

  if (loading) return <p className="page-loading">Loading…</p>;
  if (!user || user.role !== "admin") return <Navigate to="/admin/login" replace />;

  function signOut() {
    logout();
    navigate("/admin/login");
  }

  return (
    <div className="admin-shell">
      <aside className="admin-side">
        <NavLink to="/admin" end className="brand"><Logo color="#fff" /> <span>Paysplit <small>Admin</small></span></NavLink>
        <nav aria-label="Admin">
          <NavLink to="/admin" end>Overview</NavLink>
          <NavLink to="/admin/users">Manage Users</NavLink>
          <NavLink to="/admin/reviews">Reviews &amp; Tools</NavLink>
          <NavLink to="/admin/settings">Settings</NavLink>
        </nav>
        <div className="admin-me">
          <span className="avatar" aria-hidden="true">{user.firstName?.[0]}{user.lastName?.[0]}</span>
          <span><strong>{user.firstName}</strong><small>{user.email}</small></span>
        </div>
        <button type="button" className="btn-glass" onClick={() => setConfirming(true)}>Sign Out</button>
      </aside>
      <main className="admin-main">
        <Outlet />
      </main>
      {confirming && (
        <Popover label="Sign out" onClose={() => setConfirming(false)}>
          <SignOutConfirm onCancel={() => setConfirming(false)} onConfirm={signOut} />
        </Popover>
      )}
    </div>
  );
}
