import React from 'react';
import DashboardLayout from './DashboardLayout';
import { LayoutDashboard, GraduationCap, Users, UserPlus, BookOpen, FileText, CalendarDays, MessageSquare, ClipboardList, Settings, PenLine, Printer, Package, BarChart2, FileStack, Heart, DollarSign, Monitor, ArrowUpCircle, Database, CalendarCheck, Building2, Activity, ShieldCheck, Video, BookMarked, CreditCard, Trophy, BadgeDollarSign, GitBranch, UserCog } from 'lucide-react';
import { usePermissions } from '@/hooks/usePermissions';

const allItems = [
  { path: '/admin', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
  { path: '/admin/students', label: 'Students', short: 'Students', icon: GraduationCap },
  { path: '/admin/add-student', label: 'Add Student', short: 'Enroll', icon: UserPlus },
  { path: '/admin/staff', label: 'Staff', short: 'Staff', icon: Users },
  { path: '/admin/add-staff', label: 'Add Staff', short: 'Hire', icon: UserPlus },
  { path: '/admin/add-parent', label: 'Add Parent', short: 'Parent', icon: Heart },
  { path: '/admin/parents', label: 'Manage Parents', short: 'Parents', icon: Users },
  { path: '/admin/branches', label: 'Branches', short: 'Branches', icon: GitBranch },
  { path: '/admin/classes', label: 'Classes', short: 'Classes', icon: BookOpen },
  { path: '/admin/subjects', label: 'Subjects', short: 'Subjects', icon: FileText },
  { path: '/admin/departments', label: 'Departments', short: 'Depts', icon: Building2 },
  { path: '/admin/promotions', label: 'Promotions', short: 'Promote', icon: ArrowUpCircle },
  { path: '/admin/sessions', label: 'Sessions', short: 'Sessions', icon: CalendarCheck },
  { path: '/admin/attendance', label: 'Attendance', short: 'Attend', icon: CalendarDays },
  { path: '/admin/add-scores', label: 'Add Scores', short: 'Scores', icon: PenLine },
  { path: '/admin/results', label: 'Results', short: 'Results', icon: ClipboardList },
  { path: '/admin/print-results', label: 'Print Results', short: 'Print', icon: Printer },
  { path: '/admin/bulk-reports', label: 'Bulk Report Cards', short: 'Reports', icon: FileStack },
  { path: '/admin/fees', label: 'Fees Management', short: 'Fees', icon: DollarSign },
  { path: '/admin/inventory', label: 'Inventory', short: 'Stock', icon: Package },
  { path: '/admin/analytics', label: 'Analytics', short: 'Stats', icon: BarChart2 },
  { path: '/admin/cbt', label: 'CBT Exams', short: 'Exams', icon: Monitor },
  { path: '/admin/messages', label: 'Messages', short: 'Inbox', icon: MessageSquare },
  { path: '/admin/zoom', label: 'Google Meet', short: 'Meet', icon: Video },
  { path: '/admin/duty-roster', label: 'Duty Roster', short: 'Duty', icon: ShieldCheck },
  { path: '/admin/library', label: 'Library', short: 'Books', icon: BookMarked },
  { path: '/admin/cards', label: 'Card Management', short: 'Cards', icon: CreditCard },
  { path: '/admin/export', label: 'Data Export', short: 'Export', icon: Database },
  { path: '/admin/system-logs', label: 'System Logs', short: 'Logs', icon: Activity },
  { path: '/admin/settings', label: 'Settings', short: 'Settings', icon: Settings },
  { path: '/admin/user-permissions', label: 'User Permissions', short: 'Access', icon: UserCog },
  { path: '/admin/rewards', label: 'Rewards', short: 'Rewards', icon: Trophy },
  { path: '/admin/bonus-management', label: 'Bonus Management', short: 'Bonus', icon: BadgeDollarSign },
  { path: '/admin/payments', label: 'Payment History', short: 'Pay', icon: DollarSign },
];

export default function AdminLayout() {
  const { can } = usePermissions();
  const navItems = allItems.filter((item) => can(item.path));
  const bottomTabs = [
    { path: '/admin', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
    { path: '/admin/results', label: 'Results', short: 'Results', icon: ClipboardList },
    { path: '/admin/messages', label: 'Messages', short: 'Inbox', icon: MessageSquare },
    { path: '/admin/settings', label: 'Settings', short: 'Profile', icon: Settings },
  ].filter((item) => can(item.path));
  return <DashboardLayout navItems={navItems} title="Admin Panel" bottomTabs={bottomTabs} />;
}