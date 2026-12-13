import React from 'react';
import DashboardLayout from './DashboardLayout';
import { LayoutDashboard, GraduationCap, CalendarDays, ClipboardList, MessageSquare, User, FileText, Monitor, Video, Wrench, BookMarked, Trophy, Wallet, Receipt } from 'lucide-react';
import { usePermissions } from '@/hooks/usePermissions';

function StaffLayoutInner() {
  const { can } = usePermissions();

  // First 4 appear in bottom tab bar on mobile; rest go into "More" sheet
  const allNavItems = [
    { path: '/staff', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
    { path: '/staff/my-students', label: 'My Students', short: 'Students', icon: GraduationCap },
    { path: '/staff/attendance', label: 'Attendance', short: 'Attend', icon: CalendarDays },
    { path: '/staff/profile', label: 'My Profile', short: 'Profile', icon: User },
    { path: '/staff/scores', label: 'Enter Scores', short: 'Scores', icon: ClipboardList },
    { path: '/staff/result-preview', label: 'Result Preview', short: 'Results', icon: FileText },
    { path: '/staff/cbt', label: 'CBT Exams', short: 'Exams', icon: Monitor },
    { path: '/staff/zoom', label: 'Google Meet', short: 'Meet', icon: Video },
    { path: '/staff/super-tools', label: 'Super Tools', short: 'Tools', icon: Wrench },
    { path: '/staff/library', label: 'Library', short: 'Books', icon: BookMarked },
    { path: '/staff/performance', label: 'Performance Rewards', short: 'Rewards', icon: Trophy },
    { path: '/staff/bank-details', label: 'Bank Details', short: 'Bank', icon: Wallet },
    { path: '/staff/payments', label: 'Payment History', short: 'Pay', icon: Receipt },
    { path: '/staff/messages', label: 'Messages', short: 'Inbox', icon: MessageSquare },
  ];

  const navItems = allNavItems.filter((item) => can(item.path));
  const bottomTabs = [
    { path: '/staff', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
    { path: '/staff/result-preview', label: 'Result Preview', short: 'Results', icon: FileText },
    { path: '/staff/messages', label: 'Messages', short: 'Inbox', icon: MessageSquare },
    { path: '/staff/profile', label: 'My Profile', short: 'Profile', icon: User },
  ].filter((item) => can(item.path));

  return <DashboardLayout navItems={navItems} title="Staff Panel" bottomTabs={bottomTabs} />;
}

export default function StaffLayout() {
  return <StaffLayoutInner />;
}