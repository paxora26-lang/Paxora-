/**
 * Central registry of route path → dynamic import function.
 *
 * DashboardLayout calls prefetchRoute(path) on link hover/focus so the
 * target chunk downloads BEFORE the user clicks. Because Vite resolves
 * identical dynamic-import specifiers to the same chunk, the browser
 * caches the prefetched module and the lazy component resolves instantly
 * on navigation — no Suspense spinner, no perceived delay.
 */
const routes = {
  // Admin
  '/admin': () => import('@/pages/admin/AdminDashboard'),
  '/admin/students': () => import('@/pages/admin/ManageStudents'),
  '/admin/add-student': () => import('@/pages/admin/AddStudent'),
  '/admin/staff': () => import('@/pages/admin/ManageStaff'),
  '/admin/add-staff': () => import('@/pages/admin/AddStaff'),
  '/admin/add-parent': () => import('@/pages/admin/AddParent'),
  '/admin/parents': () => import('@/pages/admin/ManageParents'),
  '/admin/branches': () => import('@/pages/admin/Branches'),
  '/admin/classes': () => import('@/pages/admin/ManageClasses'),
  '/admin/subjects': () => import('@/pages/admin/ManageSubjects'),
  '/admin/departments': () => import('@/pages/admin/ManageDepartments'),
  '/admin/promotions': () => import('@/pages/admin/StudentPromotions'),
  '/admin/sessions': () => import('@/pages/admin/ManageSessions'),
  '/admin/attendance': () => import('@/pages/admin/AdminAttendance'),
  '/admin/add-scores': () => import('@/pages/admin/AdminAddScores'),
  '/admin/results': () => import('@/pages/admin/AdminResults'),
  '/admin/print-results': () => import('@/pages/admin/AdminPrintResults'),
  '/admin/bulk-reports': () => import('@/pages/admin/BulkReportCards'),
  '/admin/fees': () => import('@/pages/admin/AdminFees'),
  '/admin/inventory': () => import('@/pages/admin/AdminInventory'),
  '/admin/analytics': () => import('@/pages/admin/AdminAnalytics'),
  '/admin/cbt': () => import('@/pages/admin/AdminCbt'),
  '/admin/messages': () => import('@/pages/admin/AdminMessages'),
  '/admin/zoom': () => import('@/pages/admin/AdminZoom'),
  '/admin/duty-roster': () => import('@/pages/admin/DutyRoster'),
  '/admin/library': () => import('@/pages/admin/AdminLibrary'),
  '/admin/cards': () => import('@/pages/admin/CardManagement'),
  '/admin/export': () => import('@/pages/admin/DataExport'),
  '/admin/system-logs': () => import('@/pages/admin/SystemLogs'),
  '/admin/settings': () => import('@/pages/admin/AdminSettings'),
  '/admin/user-permissions': () => import('@/pages/admin/UserPermissions'),
  '/admin/rewards': () => import('@/pages/admin/AdminPerformance'),
  '/admin/reward-settings': () => import('@/pages/admin/AdminRewardSettings'),
  '/admin/bonus-management': () => import('@/pages/admin/AdminBonusManagement'),
  '/admin/payments': () => import('@/pages/admin/AdminPaymentHistory'),
  // Staff
  '/staff': () => import('@/pages/staff/StaffDashboard'),
  '/staff/my-students': () => import('@/pages/staff/MyStudents'),
  '/staff/attendance': () => import('@/pages/staff/TakeAttendance'),
  '/staff/scores': () => import('@/pages/staff/EnterScores'),
  '/staff/messages': () => import('@/pages/staff/StaffMessages'),
  '/staff/profile': () => import('@/pages/staff/StaffProfile'),
  '/staff/result-preview': () => import('@/pages/staff/ResultPreview'),
  '/staff/cbt': () => import('@/pages/staff/StaffCbt'),
  '/staff/zoom': () => import('@/pages/staff/StaffZoom'),
  '/staff/super-tools': () => import('@/pages/staff/SuperTools'),
  '/staff/library': () => import('@/pages/staff/StaffLibrary'),
  '/staff/performance': () => import('@/pages/staff/StaffPerformance'),
  '/staff/performance-history': () => import('@/pages/staff/StaffPerformanceHistory'),
  '/staff/bank-details': () => import('@/pages/staff/StaffBankDetails'),
  '/staff/payments': () => import('@/pages/staff/StaffPaymentHistory'),
  // Student
  '/student': () => import('@/pages/student/StudentDashboard'),
  '/student/attendance': () => import('@/pages/student/StudentAttendance'),
  '/student/results': () => import('@/pages/student/StudentResults'),
  '/student/messages': () => import('@/pages/student/StudentMessages'),
  '/student/profile': () => import('@/pages/student/StudentProfile'),
  '/student/subjects': () => import('@/pages/student/StudentSubjects'),
  '/student/cbt': () => import('@/pages/student/StudentCbt'),
  '/student/zoom': () => import('@/pages/student/StudentZoom'),
  '/student/coach': () => import('@/pages/student/AcademicCoach'),
  '/student/resources': () => import('@/pages/student/StudentResources'),
  '/student/progress': () => import('@/pages/student/StudentProgress'),
  // Parent
  '/parent': () => import('@/pages/parent/ParentDashboard'),
  '/parent/results': () => import('@/pages/parent/ParentResults'),
  '/parent/attendance': () => import('@/pages/parent/ParentAttendance'),
  '/parent/notifications': () => import('@/pages/parent/ParentNotifications'),
  '/parent/profile': () => import('@/pages/parent/ParentProfile'),
};

const prefetched = new Set();

export function prefetchRoute(path) {
  if (prefetched.has(path)) return;
  const importer = routes[path];
  if (!importer) return;
  prefetched.add(path);
  // Fire-and-forget — browser caches the module; lazy component resolves instantly on click.
  importer().catch(() => {});
}