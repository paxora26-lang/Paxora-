import React from 'react';
import { LayoutDashboard, BookOpen, CalendarDays, Bell, User } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';

// All 5 fit in bottom bar — no overflow needed
const navItems = [
  { path: '/parent', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
  { path: '/parent/results', label: 'Reports', short: 'Reports', icon: BookOpen },
  { path: '/parent/attendance', label: 'Attendance', short: 'Attend', icon: CalendarDays },
  { path: '/parent/notifications', label: 'Alerts', short: 'Alerts', icon: Bell },
  { path: '/parent/profile', label: 'Profile', short: 'Profile', icon: User },
];

export default function ParentLayout() {
  const bottomTabs = [
    { path: '/parent', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
    { path: '/parent/results', label: 'Reports', short: 'Results', icon: BookOpen },
    { path: '/parent/notifications', label: 'Alerts', short: 'Alerts', icon: Bell },
    { path: '/parent/profile', label: 'Profile', short: 'Profile', icon: User },
  ];
  return <DashboardLayout navItems={navItems} title="Parent Portal" bottomTabs={bottomTabs} />;
}