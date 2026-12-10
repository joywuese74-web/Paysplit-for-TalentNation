import { Routes, Route, Navigate } from "react-router-dom";
import ProtectedRoute from "./ProtectedRoute";
import AppLayout from "./components/AppLayout";
import Landing from "./pages/Landing";
import Dashboard from "./pages/Dashboard";
import Wallets from "./pages/Wallets";
import WalletDetail from "./pages/WalletDetail";
import Beneficiaries from "./pages/Beneficiaries";
import BeneficiaryDetail from "./pages/BeneficiaryDetail";
import Rules from "./pages/Rules";
import RuleForm from "./pages/RuleForm";
import SplitDetail from "./pages/SplitDetail";
import Transactions from "./pages/Transactions";

// TEMPORARY placeholder for the KYC page (comes with Dojah)
function Kyc() {
  return (
    <div className="card">
      <h1>Identity verification</h1>
      <p className="muted">Coming next.</p>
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
        <Route path="/wallets" element={<Wallets />} />
        <Route path="/wallets/:id" element={<WalletDetail />} />
        <Route path="/beneficiaries" element={<Beneficiaries />} />
        <Route path="/beneficiaries/:id" element={<BeneficiaryDetail />} />
        <Route path="/rules" element={<Rules />} />
        <Route path="/rules/new" element={<RuleForm />} />
        <Route path="/rules/:id/edit" element={<RuleForm />} />
        <Route path="/splits/:id" element={<SplitDetail />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/kyc" element={<Kyc />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
