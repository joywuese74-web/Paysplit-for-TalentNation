import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import Logo from "./Logo";

// The frame around every logged-in page: top bar with tabs, user menu, then the page itself
export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const initials = `${user.firstName?.[0] || ""}${user.lastName?.[0] || ""}`.toUpperCase();

  function handleLogout() {
    logout();
    navigate("/");
  }

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/dashboard" className="brand dark"><Logo /> <span>Paysplit</span></NavLink>
        <nav aria-label="Main" className="tabs">
          <NavLink to="/dashboard">Dashboard</NavLink>
          <NavLink to="/transactions">Transactions</NavLink>
          <NavLink to="/wallets">My Wallet</NavLink>
          <NavLink to="/beneficiaries">Beneficiaries</NavLink>
          <NavLink to="/rules">Split Rules</NavLink>
          {user.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
        </nav>
        <div className="user-menu">
          <span className="avatar" aria-hidden="true">{initials}</span>
          <span className="user-name">{user.firstName}</span>
          <button type="button" className="btn-ghost" onClick={handleLogout}>Log out</button>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}
