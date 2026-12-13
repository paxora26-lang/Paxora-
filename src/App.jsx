import { Suspense } from 'react';
import { lazyImport } from '@/lib/lazy';
import { Toaster } from "@/components/ui/toaster"
import { Toaster as SonnerToaster } from "sonner"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import { SchoolAuthProvider } from '@/lib/schoolAuth.jsx';

import PortalEntry from '@/pages/PortalEntry';
import PortalLogin from '@/pages/PortalLogin';
import ErrorBoundary from '@/components/ErrorBoundary';
import PaxoraSplash from '@/components/shared/PaxoraSplash';
import { PlatformAuthProvider } from '@/lib/platformAuth.jsx';
import { useAndroidBackHandler } from '@/hooks/useAndroidBackHandler';

// Layouts, route guards, and PWA prompt are lazy-loaded so entry & login pages
// do not pull dashboard shell, navigation, or motion dependencies upfront.
const AdminLayout = lazyImport(() => import('@/components/layout/AdminLayout'));
const StaffLayout = lazyImport(() => import('@/components/layout/StaffLayout'));
const StudentLayout = lazyImport(() => import('@/components/layout/StudentLayout'));
const ParentLayout = lazyImport(() => import('@/components/layout/ParentLayout'));
const SuperAdminLayout = lazyImport(() => import('@/components/layout/SuperAdminLayout'));
const ProtectedRoute = lazyImport(() => import('@/components/auth/ProtectedRoute'));
const PlatformAdminProtectedRoute = lazyImport(() => import('@/components/auth/PlatformAdminProtectedRoute'));
const PlanFeatureGate = lazyImport(() => import('@/components/plan/PlanFeatureGate'));
const PwaInstallPrompt = lazyImport(() => import('@/components/shared/PwaInstallPrompt'));

// Route pages are lazy-loaded so the initial bundle stays small and loads fast.
// Each portal page is fetched on demand — this scales as more pages are added.
const AdminDashboard = lazyImport(() => import('@/pages/admin/AdminDashboard'));
const PrivacyPolicy = lazyImport(() => import('@/pages/PrivacyPolicy'));
const TermsOfService = lazyImport(() => import('@/pages/TermsOfService'));
const AddStudent = lazyImport(() => import('@/pages/admin/AddStudent'));
const AddStaff = lazyImport(() => import('@/pages/admin/AddStaff'));
const ManageStudents = lazyImport(() => import('@/pages/admin/ManageStudents'));
const ManageStaff = lazyImport(() => import('@/pages/admin/ManageStaff'));
const ManageClasses = lazyImport(() => import('@/pages/admin/ManageClasses'));
const ManageSubjects = lazyImport(() => import('@/pages/admin/ManageSubjects'));
const ManageDepartments = lazyImport(() => import('@/pages/admin/ManageDepartments'));
const AdminAttendance = lazyImport(() => import('@/pages/admin/AdminAttendance'));
const AdminMessages = lazyImport(() => import('@/pages/admin/AdminMessages'));
const AdminSettings = lazyImport(() => import('@/pages/admin/AdminSettings'));
const AdminResults = lazyImport(() => import('@/pages/admin/AdminResults'));
const AdminAddScores = lazyImport(() => import('@/pages/admin/AdminAddScores'));
const AdminPrintResults = lazyImport(() => import('@/pages/admin/AdminPrintResults'));
const AdminInventory = lazyImport(() => import('@/pages/admin/AdminInventory'));
const AdminAnalytics = lazyImport(() => import('@/pages/admin/AdminAnalytics'));
const BulkReportCards = lazyImport(() => import('@/pages/admin/BulkReportCards'));
const AdminFees = lazyImport(() => import('@/pages/admin/AdminFees'));
const AddParent = lazyImport(() => import('@/pages/admin/AddParent'));
const ManageParents = lazyImport(() => import('@/pages/admin/ManageParents'));
const AdminBranches = lazyImport(() => import('@/pages/admin/Branches'));
const AdminCbt = lazyImport(() => import('@/pages/admin/AdminCbt'));
const ManageSessions = lazyImport(() => import('@/pages/admin/ManageSessions'));
const StudentPromotions = lazyImport(() => import('@/pages/admin/StudentPromotions'));
const DataExport = lazyImport(() => import('@/pages/admin/DataExport'));
const DutyRoster = lazyImport(() => import('@/pages/admin/DutyRoster'));
const AdminZoom = lazyImport(() => import('@/pages/admin/AdminZoom'));
const StaffZoom = lazyImport(() => import('@/pages/staff/StaffZoom'));
const StudentZoom = lazyImport(() => import('@/pages/student/StudentZoom'));
const SuperTools = lazyImport(() => import('@/pages/staff/SuperTools'));
const StaffLibrary = lazyImport(() => import('@/pages/staff/StaffLibrary'));
const AdminLibrary = lazyImport(() => import('@/pages/admin/AdminLibrary'));
const CardManagement = lazyImport(() => import('@/pages/admin/CardManagement'));
const StudentResources = lazyImport(() => import('@/pages/student/StudentResources'));
const SystemLogs = lazyImport(() => import('@/pages/admin/SystemLogs'));
const UserPermissions = lazyImport(() => import('@/pages/admin/UserPermissions'));
const StaffCbt = lazyImport(() => import('@/pages/staff/StaffCbt'));
const StudentCbt = lazyImport(() => import('@/pages/student/StudentCbt'));
const ParentDashboard = lazyImport(() => import('@/pages/parent/ParentDashboard'));
const ParentResults = lazyImport(() => import('@/pages/parent/ParentResults'));
const ParentAttendance = lazyImport(() => import('@/pages/parent/ParentAttendance'));
const ParentNotifications = lazyImport(() => import('@/pages/parent/ParentNotifications'));
const ParentProfile = lazyImport(() => import('@/pages/parent/ParentProfile'));
const StaffDashboard = lazyImport(() => import('@/pages/staff/StaffDashboard'));
const MyStudents = lazyImport(() => import('@/pages/staff/MyStudents'));
const TakeAttendance = lazyImport(() => import('@/pages/staff/TakeAttendance'));
const EnterScores = lazyImport(() => import('@/pages/staff/EnterScores'));
const StaffMessages = lazyImport(() => import('@/pages/staff/StaffMessages'));
const StaffProfile = lazyImport(() => import('@/pages/staff/StaffProfile'));
const ResultPreview = lazyImport(() => import('@/pages/staff/ResultPreview'));
const StudentDashboard = lazyImport(() => import('@/pages/student/StudentDashboard'));
const StudentAttendance = lazyImport(() => import('@/pages/student/StudentAttendance'));
const StudentResults = lazyImport(() => import('@/pages/student/StudentResults'));
const StudentMessages = lazyImport(() => import('@/pages/student/StudentMessages'));
const StudentProfile = lazyImport(() => import('@/pages/student/StudentProfile'));
const StudentSubjects = lazyImport(() => import('@/pages/student/StudentSubjects'));
const AcademicCoach = lazyImport(() => import('@/pages/student/AcademicCoach'));
const StudentProgress = lazyImport(() => import('@/pages/student/StudentProgress'));
const StaffPerformance = lazyImport(() => import('@/pages/staff/StaffPerformance'));
const StaffPerformanceHistory = lazyImport(() => import('@/pages/staff/StaffPerformanceHistory'));
const StaffPaymentHistory = lazyImport(() => import('@/pages/staff/StaffPaymentHistory'));
const AdminPerformance = lazyImport(() => import('@/pages/admin/AdminPerformance'));
const AdminRewardSettings = lazyImport(() => import('@/pages/admin/AdminRewardSettings'));
const AdminBonusManagement = lazyImport(() => import('@/pages/admin/AdminBonusManagement'));
const AdminPaymentHistory = lazyImport(() => import('@/pages/admin/AdminPaymentHistory'));
const StaffBankDetails = lazyImport(() => import('@/pages/staff/StaffBankDetails'));
const SuperAdminDashboard = lazyImport(() => import('@/pages/superadmin/SuperAdminDashboard'));
const SuperAdminAllSchools = lazyImport(() => import('@/pages/superadmin/AllSchools'));
const SuperAdminAddSchool = lazyImport(() => import('@/pages/superadmin/AddSchool'));
const SuperAdminSubscriptions = lazyImport(() => import('@/pages/superadmin/Subscriptions'));
const SuperAdminSuspended = lazyImport(() => import('@/pages/superadmin/SuspendedSchools'));
const SuperAdminDisabled = lazyImport(() => import('@/pages/superadmin/DisabledSchools'));
const SuperAdminSchoolDetails = lazyImport(() => import('@/pages/superadmin/SchoolDetails'));
const SuperAdminEditSchool = lazyImport(() => import('@/pages/superadmin/EditSchool'));
const SuperAdminAuditLogs = lazyImport(() => import('@/pages/superadmin/AuditLogs'));
const SuperAdminPlatformSettings = lazyImport(() => import('@/pages/superadmin/PlatformSettings'));
const PlatformLogin = lazyImport(() => import('@/pages/superadmin/PlatformLogin'));
const PlatformAdminManagement = lazyImport(() => import('@/pages/superadmin/PlatformAdminManagement'));
const SuperAdminAIManagement = lazyImport(() => import('@/pages/superadmin/AIManagement'));
const SuperAdminAISchoolDetail = lazyImport(() => import('@/pages/superadmin/AISchoolDetail'));
const SuperAdminPerformance = lazyImport(() => import('@/pages/superadmin/PerformanceMonitor'));
const SuperAdminSmsCredits = lazyImport(() => import('@/pages/superadmin/SmsCreditManagement'));

const RouteFallback = () => (
  <div className="fixed inset-0 flex items-center justify-center">
    <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin"></div>
  </div>
);

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();
  const location = useLocation();

  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin"></div>
      </div>
    );
  }

  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      navigateToLogin();
      return null;
    }
  }

  return (
    <SchoolAuthProvider>
      <PlatformAuthProvider>
      <ErrorBoundary source="AppRouter" fallbackMessage="Unable to load the application. Please refresh.">
      <Suspense fallback={<RouteFallback />}>
      <Routes location={location}>
        <Route path="/" element={<PortalEntry />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/terms" element={<TermsOfService />} />
        <Route path="/login/admin" element={<PortalLogin portal="admin" />} />
        <Route path="/login/staff" element={<PortalLogin portal="staff" />} />
        <Route path="/login/student" element={<PortalLogin portal="student" />} />
        <Route path="/login/parent" element={<PortalLogin portal="parent" />} />

        <Route path="/superadmin/login" element={<PlatformLogin />} />
        <Route path="/superadmin" element={<PlatformAdminProtectedRoute><SuperAdminLayout /></PlatformAdminProtectedRoute>}>
          <Route index element={<SuperAdminDashboard />} />
          <Route path="schools" element={<SuperAdminAllSchools />} />
          <Route path="add-school" element={<SuperAdminAddSchool />} />
          <Route path="subscriptions" element={<SuperAdminSubscriptions />} />
          <Route path="suspended" element={<SuperAdminSuspended />} />
          <Route path="disabled" element={<SuperAdminDisabled />} />
          <Route path="schools/:id" element={<SuperAdminSchoolDetails />} />
          <Route path="schools/:id/edit" element={<SuperAdminEditSchool />} />
          <Route path="audit-logs" element={<SuperAdminAuditLogs />} />
          <Route path="platform-settings" element={<SuperAdminPlatformSettings />} />
          <Route path="ai" element={<SuperAdminAIManagement />} />
          <Route path="ai/:schoolId" element={<SuperAdminAISchoolDetail />} />
          <Route path="performance" element={<SuperAdminPerformance />} />
          <Route path="sms-credits" element={<SuperAdminSmsCredits />} />
          <Route path="admins" element={<PlatformAdminManagement />} />
        </Route>

        <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin']}><AdminLayout /></ProtectedRoute>}>
          <Route index element={<AdminDashboard />} />
          <Route path="add-student" element={<AddStudent />} />
          <Route path="add-staff" element={<AddStaff />} />
          <Route path="students" element={<ManageStudents />} />
          <Route path="staff" element={<ManageStaff />} />
          <Route path="classes" element={<ManageClasses />} />
          <Route path="subjects" element={<ManageSubjects />} />
          <Route path="departments" element={<ManageDepartments />} />
          <Route path="attendance" element={<AdminAttendance />} />
          <Route path="messages" element={<AdminMessages />} />
          <Route path="results" element={<AdminResults />} />
          <Route path="add-scores" element={<AdminAddScores />} />
          <Route path="print-results" element={<AdminPrintResults />} />
          <Route path="inventory" element={<PlanFeatureGate feature="inventory" featureLabel="Inventory" backTo="/admin" backLabel="Back to Dashboard"><AdminInventory /></PlanFeatureGate>} />
          <Route path="analytics" element={<AdminAnalytics />} />
          <Route path="bulk-reports" element={<BulkReportCards />} />
          <Route path="fees" element={<PlanFeatureGate feature="finance_sheet" featureLabel="Fees Management" backTo="/admin" backLabel="Back to Dashboard"><AdminFees /></PlanFeatureGate>} />
          <Route path="add-parent" element={<AddParent />} />
          <Route path="parents" element={<ManageParents />} />
          <Route path="branches" element={<AdminBranches />} />
          <Route path="cbt" element={<AdminCbt />} />
          <Route path="sessions" element={<ManageSessions />} />
          <Route path="promotions" element={<StudentPromotions />} />
          <Route path="export" element={<DataExport />} />
          <Route path="duty-roster" element={<DutyRoster />} />
          <Route path="zoom" element={<PlanFeatureGate feature="zoom" featureLabel="Google Meet Classes" backTo="/admin" backLabel="Back to Dashboard"><AdminZoom /></PlanFeatureGate>} />
          <Route path="library" element={<AdminLibrary />} />
          <Route path="cards" element={<CardManagement />} />
          <Route path="system-logs" element={<SystemLogs />} />
          <Route path="user-permissions" element={<UserPermissions />} />
          <Route path="settings" element={<AdminSettings />} />
          <Route path="rewards" element={<PlanFeatureGate feature="rewards" featureLabel="Teacher Rewards" backTo="/admin" backLabel="Back to Dashboard"><AdminPerformance /></PlanFeatureGate>} />
          <Route path="reward-settings" element={<PlanFeatureGate feature="rewards" featureLabel="Reward Settings" backTo="/admin" backLabel="Back to Dashboard"><AdminRewardSettings /></PlanFeatureGate>} />
          <Route path="bonus-management" element={<PlanFeatureGate feature="bonus_management" featureLabel="Bonus Management" backTo="/admin" backLabel="Back to Dashboard"><AdminBonusManagement /></PlanFeatureGate>} />
          <Route path="payments" element={<PlanFeatureGate feature="payment_history" featureLabel="Payment History" backTo="/admin" backLabel="Back to Dashboard"><AdminPaymentHistory /></PlanFeatureGate>} />
        </Route>

        <Route path="/staff" element={<ProtectedRoute allowedRoles={['staff']}><StaffLayout /></ProtectedRoute>}>
          <Route index element={<StaffDashboard />} />
          <Route path="my-students" element={<MyStudents />} />
          <Route path="attendance" element={<TakeAttendance />} />
          <Route path="scores" element={<EnterScores />} />
          <Route path="messages" element={<StaffMessages />} />
          <Route path="profile" element={<StaffProfile />} />
          <Route path="result-preview" element={<ResultPreview />} />
          <Route path="cbt" element={<StaffCbt />} />
          <Route path="zoom" element={<PlanFeatureGate feature="zoom" featureLabel="Zoom Sessions" backTo="/staff" backLabel="Back to Dashboard"><StaffZoom /></PlanFeatureGate>} />
          <Route path="super-tools" element={<SuperTools />} />
          <Route path="library" element={<StaffLibrary />} />
          <Route path="performance" element={<PlanFeatureGate feature="rewards" featureLabel="Performance Rewards" backTo="/staff" backLabel="Back to Dashboard"><StaffPerformance /></PlanFeatureGate>} />
          <Route path="performance-history" element={<PlanFeatureGate feature="rewards" featureLabel="Performance History" backTo="/staff" backLabel="Back to Dashboard"><StaffPerformanceHistory /></PlanFeatureGate>} />
          <Route path="bank-details" element={<PlanFeatureGate feature="payment_history" featureLabel="Bank Details" backTo="/staff" backLabel="Back to Dashboard"><StaffBankDetails /></PlanFeatureGate>} />
          <Route path="payments" element={<PlanFeatureGate feature="payment_history" featureLabel="Payment History" backTo="/staff" backLabel="Back to Dashboard"><StaffPaymentHistory /></PlanFeatureGate>} />
        </Route>

        <Route path="/student" element={<ProtectedRoute allowedRoles={['student']}><StudentLayout /></ProtectedRoute>}>
          <Route index element={<StudentDashboard />} />
          <Route path="attendance" element={<StudentAttendance />} />
          <Route path="results" element={<StudentResults />} />
          <Route path="messages" element={<StudentMessages />} />
          <Route path="profile" element={<StudentProfile />} />
          <Route path="subjects" element={<StudentSubjects />} />
          <Route path="cbt" element={<StudentCbt />} />
          <Route path="zoom" element={<PlanFeatureGate feature="zoom" featureLabel="Google Meet Classes" backTo="/student" backLabel="Back to Dashboard"><StudentZoom /></PlanFeatureGate>} />
          <Route path="coach" element={<PlanFeatureGate feature="ai_coach" featureLabel="AI Coach" backTo="/student" backLabel="Back to Dashboard"><AcademicCoach /></PlanFeatureGate>} />
          <Route path="resources" element={<StudentResources />} />
          <Route path="progress" element={<StudentProgress />} />
        </Route>

        <Route path="/parent" element={<ProtectedRoute allowedRoles={['parent']}><ParentLayout /></ProtectedRoute>}>
          <Route index element={<ParentDashboard />} />
          <Route path="results" element={<ParentResults />} />
          <Route path="attendance" element={<ParentAttendance />} />
          <Route path="notifications" element={<ParentNotifications />} />
          <Route path="profile" element={<ParentProfile />} />
        </Route>

        <Route path="*" element={<PageNotFound />} />
      </Routes>
      </Suspense>
      </ErrorBoundary>
      </PlatformAuthProvider>
    </SchoolAuthProvider>
  );
};

function App() {
  useAndroidBackHandler();
  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <PaxoraSplash />
        <Router>
          <AuthenticatedApp />
        </Router>
        <Toaster />
        <SonnerToaster position="top-right" richColors />
        <Suspense fallback={null}>
          <PwaInstallPrompt />
        </Suspense>
      </QueryClientProvider>
    </AuthProvider>
  )
}

export default App