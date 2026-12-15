import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { Keywords } from "./pages/Keywords";
import { Leads } from "./pages/Leads";
import { Orders } from "./pages/Orders";
import { Assistant } from "./pages/Assistant";
import { Tickets } from "./pages/Tickets";
import { AdminWebsites } from "./pages/admin/Websites";
import { AdminHostings } from "./pages/admin/Hostings";
import { AdminUsers } from "./pages/admin/Users";
import { AdminSyncLogs } from "./pages/admin/SyncLogs";
import { AdminLoginLogs } from "./pages/admin/LoginLogs";
import { Account } from "./pages/Account";
import { ForgotPassword, ResetPassword, VerifyEmail } from "./pages/EmailLinks";
import { Privacy } from "./pages/Privacy";
import { useSession } from "./lib/session";

function ProtectedLayout() {
  const { isAuthenticated, isLoading } = useSession();
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-muted">
        Đang tải...
      </div>
    );
  }
  if (!isAuthenticated) return <Navigate to="/" replace />;
  return <AppShell />;
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route element={<ProtectedLayout />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/keywords" element={<Keywords />} />
        <Route path="/leads" element={<Leads />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/tickets" element={<Tickets />} />
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/account" element={<Account />} />
        <Route path="/admin/websites" element={<AdminWebsites />} />
        <Route path="/admin/hostings" element={<AdminHostings />} />
        <Route path="/admin/users" element={<AdminUsers />} />
        <Route path="/admin/login-logs" element={<AdminLoginLogs />} />
        <Route path="/admin/sync-logs" element={<AdminSyncLogs />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
