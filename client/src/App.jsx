import { Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./AuthContext";
import ProtectedRoute from "./ProtectedRoute";
import Landing from "./pages/Landing";

// TEMPORARY: replaced by the Figma dashboard next
function Dashboard() {
  const { user, logout } = useAuth();
  return (
    <div style={{ margin: 40 }}>
      <h1>Hello, {user.firstName}!</h1>
      <p>KYC status: {user.kycStatus}</p>
      <button onClick={logout}>Log out</button>
    </div>
  );
}

// TEMPORARY: the KYC flow comes with Dojah
function Kyc() {
  return (
    <div style={{ margin: 40 }}>
      <h1>Identity verification</h1>
      <p>Coming next.</p>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
      <Route path="/kyc" element={<ProtectedRoute><Kyc /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
