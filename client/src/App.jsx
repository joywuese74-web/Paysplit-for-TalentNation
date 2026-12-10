import { Routes, Route, Navigate } from "react-router-dom";
import ProtectedRoute from "./ProtectedRoute";
import AppLayout from "./components/AppLayout";
import Landing from "./pages/Landing";
import Dashboard from "./pages/Dashboard";

// TEMPORARY placeholder for pages we build next
function ComingNext({ title }) {
  return (
    <div className="card">
      <h1>{title}</h1>
      <p className="muted">This page is coming next.</p>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />

      {/* Every page inside here needs a logged-in user and shares the top bar */}
      <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/transactions" element={<ComingNext title="Transactions" />} />
        <Route path="/wallets" element={<ComingNext title="My Wallet" />} />
        <Route path="/beneficiaries" element={<ComingNext title="Beneficiaries" />} />
        <Route path="/rules" element={<ComingNext title="Split Rules" />} />
        <Route path="/kyc" element={<ComingNext title="Identity verification" />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
