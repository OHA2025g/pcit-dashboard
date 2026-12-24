import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import AuthProvider, { useAuth } from "@/components/auth/AuthProvider";
import { MeProvider } from "@/lib/api";
import { safeNextPath } from "@/lib/authRedirect";
import { Toaster } from "@/components/ui/sonner";
import AppShell from "@/components/AppShell";
import AuthLayout from "@/pages/AuthLayout";
import SignInPage from "@/pages/SignInPage";
import SignUpPage from "@/pages/SignUpPage";
import Overview from "@/pages/Overview";
import DomainDashboard from "@/pages/DomainDashboard";
import AdminPage from "@/pages/admin/AdminPage";
import TrendsPage from "@/pages/TrendsPage";
import ReportsPage from "@/pages/ReportsPage";
import ApprovalsPage from "@/pages/ApprovalsPage";
import ConvictionFormPage from "@/pages/forms/ConvictionFormPage";
import CybercrimeFormPage from "@/pages/forms/CybercrimeFormPage";
import ChargesheetFormPage from "@/pages/forms/ChargesheetFormPage";
import AntiNarcoticsFormPage from "@/pages/forms/AntiNarcoticsFormPage";
import TrainingFormPage from "@/pages/forms/TrainingFormPage";
import DeradicalizationFormPage from "@/pages/forms/DeradicalizationFormPage";
import NodalContactsPage from "@/pages/forms/NodalContactsPage";
import MeetingTrainingFeedbackFormPage from "@/pages/forms/MeetingTrainingFeedbackFormPage";
import UatPage from "@/pages/UatPage";

const Protected = () => {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) {
    const next = `${location.pathname}${location.search}`;
    const to = next && next !== "/"
      ? `/sign-in?next=${encodeURIComponent(next)}`
      : "/sign-in";
    return <Navigate to={to} replace />;
  }
  return (
    <MeProvider>
      <AppShell />
    </MeProvider>
  );
};

const AuthRoute = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [params] = useSearchParams();
  if (isAuthenticated) {
    return <Navigate to={safeNextPath(params.get("next"), "/")} replace />;
  }
  return children;
};

function App() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="App page-grain">
        <BrowserRouter>
          <AuthProvider>
            <Routes>
              <Route path="/sign-in" element={<AuthRoute><AuthLayout><SignInPage /></AuthLayout></AuthRoute>} />
              <Route path="/sign-up" element={<AuthRoute><AuthLayout><SignUpPage /></AuthLayout></AuthRoute>} />
              <Route path="/" element={<Protected />}>
                <Route index element={<Overview />} />
                <Route path="conviction" element={<DomainDashboard key="conviction" domain="conviction" />} />
                <Route path="timeliness" element={<DomainDashboard key="timeliness" domain="timeliness" />} />
                <Route path="112" element={<DomainDashboard key="emergency112" domain="emergency112" />} />
                <Route path="hsp" element={<DomainDashboard key="hsp" domain="hsp" />} />
                <Route path="cybercrime" element={<DomainDashboard key="cybercrime" domain="cybercrime" />} />
                <Route path="training" element={<DomainDashboard key="training" domain="training" />} />
                <Route path="antf" element={<DomainDashboard key="antf" domain="antf" />} />
                <Route path="admin" element={<AdminPage />} />
                <Route path="trends" element={<TrendsPage />} />
                <Route path="reports" element={<ReportsPage />} />
                <Route path="approvals" element={<ApprovalsPage />} />
                <Route path="forms" element={<Navigate to="/forms/conviction" replace />} />
                <Route path="forms/conviction" element={<ConvictionFormPage />} />
                <Route path="forms/cybercrime" element={<CybercrimeFormPage />} />
                <Route path="forms/chargesheet" element={<ChargesheetFormPage />} />
                <Route path="forms/anti-narcotics" element={<AntiNarcoticsFormPage />} />
                <Route path="forms/training" element={<TrainingFormPage />} />
                <Route path="forms/deradicalization" element={<DeradicalizationFormPage />} />
                <Route path="forms/nodal-contacts" element={<NodalContactsPage />} />
                {/* Link-only feedback form — intentionally omitted from AppShell nav */}
                <Route path="forms/meeting-training-feedback" element={<MeetingTrainingFeedbackFormPage />} />
                {/* Link-only UAT page — intentionally omitted from AppShell nav */}
                <Route path="uat" element={<UatPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <Toaster position="top-right" />
          </AuthProvider>
        </BrowserRouter>
      </div>
    </MotionConfig>
  );
}

export default App;
