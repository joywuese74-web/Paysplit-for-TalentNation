import { Link } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { calendarDate } from "../format";

// Profile & Settings. This is a simple first version; the full Figma page (edit details,
// salary source, notification settings, change password) comes next.
export default function Profile() {
  const { user } = useAuth();
  const account = user.salaryAccount?.status === "active" ? user.salaryAccount : null;
  return (
    <div className="profile-page">
      <div className="page-head"><div><h1>Profile &amp; Settings</h1></div></div>
      <article className="card">
        <h2>Personal details</h2>
        <dl className="pc-details">
          <dt>Name</dt><dd>{user.firstName} {user.lastName}</dd>
          <dt>Email</dt><dd>{user.email}</dd>
          <dt>Phone</dt><dd>{user.phone || "-"}</dd>
          <dt>Verification</dt><dd>{user.kycStatus === "approved" ? "Verified" : "Not verified"}</dd>
          <dt>Payday</dt><dd>{user.expectedSalaryDay ? `Day ${user.expectedSalaryDay} of each month` : "Not set"}</dd>
          <dt>Next expected salary</dt><dd>{calendarDate(user.nextExpectedSalaryDate) || "-"}</dd>
        </dl>
      </article>
      <article className="card">
        <h2>Salary account</h2>
        {account ? (
          <dl className="pc-details">
            <dt>Account Number</dt><dd>{account.accountNumber}</dd>
            <dt>Account Name</dt><dd>{account.accountName}</dd>
            <dt>Bank</dt><dd>{account.bankName}</dd>
          </dl>
        ) : (
          <p className="muted">No salary account yet. <Link to="/kyc">Verify your identity</Link> to get one.</p>
        )}
      </article>
    </div>
  );
}
