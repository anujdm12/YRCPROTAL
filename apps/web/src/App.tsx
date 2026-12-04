import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PERMISSIONS, ROLES } from '@yrc/shared';
import { AppShell } from './components/layout/AppShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AnnouncementsPage } from './pages/AnnouncementsPage';
import { AttendancePage } from './pages/AttendancePage';
import { BatchesPage } from './pages/BatchesPage';
import { DashboardPage } from './pages/DashboardPage';
import { DepartmentsPage } from './pages/DepartmentsPage';
import { EligibilityPage } from './pages/EligibilityPage';
import { EventDetailsPage } from './pages/EventDetailsPage';
import { EventsPage } from './pages/EventsPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { LoginPage } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { QrScannerPage } from './pages/QrScannerPage';
import { RegisterPage } from './pages/RegisterPage';
import { ReportsPage } from './pages/ReportsPage';
import { SemestersPage } from './pages/SemestersPage';
import { SettingsPage } from './pages/SettingsPage';
import { UsersPage } from './pages/UsersPage';
import { VolunteersPage } from './pages/VolunteersPage';

function ProtectedRoute({
  children,
  requiredPermission,
  disallowVolunteer,
  superAdminOnly,
}: {
  children: React.ReactNode;
  requiredPermission?: string | string[];
  disallowVolunteer?: boolean;
  superAdminOnly?: boolean;
}) {
  const { user, loading, hasPermission } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#08090D] flex items-center justify-center text-sm text-zinc-400">
        Initializing YRC SYS 2.0...
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  if (superAdminOnly && user.role !== ROLES.SUPER_ADMIN) {
    return <Navigate to="/dashboard" replace />;
  }
  if (disallowVolunteer && user.role === ROLES.VOLUNTEER) {
    return <Navigate to="/dashboard" replace />;
  }
  if (requiredPermission) {
    const perms = Array.isArray(requiredPermission) ? requiredPermission : [requiredPermission];
    if (!perms.some((p) => hasPermission(p))) {
      return <Navigate to="/dashboard" replace />;
    }
  }
  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<PublicOnlyRoute><LoginPage /></PublicOnlyRoute>} />
          <Route path="/register" element={<PublicOnlyRoute><RegisterPage /></PublicOnlyRoute>} />
          <Route path="/forgot-password" element={<PublicOnlyRoute><ForgotPasswordPage /></PublicOnlyRoute>} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route
              path="departments"
              element={
                <ProtectedRoute disallowVolunteer>
                  <DepartmentsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="volunteers"
              element={
                <ProtectedRoute requiredPermission={[PERMISSIONS.VOLUNTEERS_VIEW_ALL, PERMISSIONS.VOLUNTEERS_VIEW_DEPT]}>
                  <VolunteersPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="batches"
              element={
                <ProtectedRoute superAdminOnly>
                  <BatchesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="semesters"
              element={
                <ProtectedRoute requiredPermission={[PERMISSIONS.BATCHES_MANAGE, PERMISSIONS.ELIGIBILITY_CONFIGURE_RULES]}>
                  <SemestersPage />
                </ProtectedRoute>
              }
            />
            <Route path="events" element={<EventsPage />} />
            <Route path="events/:id" element={<EventDetailsPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route
              path="qr-scanner"
              element={
                <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE_SCAN_QR}>
                  <QrScannerPage />
                </ProtectedRoute>
              }
            />
            <Route path="eligibility" element={<EligibilityPage />} />
            <Route path="announcements" element={<AnnouncementsPage />} />
            <Route
              path="reports"
              element={
                <ProtectedRoute requiredPermission={[PERMISSIONS.REPORTS_EXPORT_UNIVERSITY, PERMISSIONS.REPORTS_EXPORT_DEPARTMENT]}>
                  <ReportsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="users"
              element={
                <ProtectedRoute requiredPermission={PERMISSIONS.USERS_MANAGE}>
                  <UsersPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="settings"
              element={
                <ProtectedRoute requiredPermission={[PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_LOGS_VIEW]}>
                  <SettingsPage />
                </ProtectedRoute>
              }
            />
            <Route path="profile" element={<ProfilePage />} />
          </Route>

          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
