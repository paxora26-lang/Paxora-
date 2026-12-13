import React from 'react';
import DashboardLayout from './DashboardLayout';
import { LayoutDashboard, CalendarDays, ClipboardList, MessageSquare, BookOpen, User, Monitor, Sparkles, Video, Library, TrendingUp } from 'lucide-react';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';

// First 4 appear in bottom tab bar on mobile; rest go into "More" sheet
// First 4 appear in the bottom tab bar on mobile (Dashboard, Attendance,
// Results, Profile); the rest go into the "More" sheet.
const allItems = [
  { path: '/student', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
  { path: '/student/attendance', label: 'Attendance', short: 'Attend', icon: CalendarDays },
  { path: '/student/results', label: 'My Results', short: 'Results', icon: ClipboardList },
  { path: '/student/profile', label: 'My Profile', short: 'Profile', icon: User },
  { path: '/student/coach', label: 'AI Coach', short: 'Coach', icon: Sparkles },
  { path: '/student/progress', label: 'My Progress', short: 'Progress', icon: TrendingUp },
  { path: '/student/subjects', label: 'Subjects', short: 'Subjects', icon: BookOpen },
  { path: '/student/cbt', label: 'Exams & CBT', short: 'Exams', icon: Monitor },
  { path: '/student/zoom', label: 'Google Meet', short: 'Meet', icon: Video },
  { path: '/student/resources', label: 'Resources', short: 'Books', icon: Library },
  { path: '/student/messages', label: 'Messages', short: 'Inbox', icon: MessageSquare },
];

export default function StudentLayout() {
  const { isFeatureAvailable } = useSchoolPlan();
  const navItems = allItems.filter((item) => {
    if (item.path === '/student/coach' && !isFeatureAvailable('ai_coach')) return false;
    if (item.path === '/student/zoom' && !isFeatureAvailable('zoom')) return false;
    return true;
  });
  const bottomTabs = [
    { path: '/student', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
    { path: '/student/results', label: 'My Results', short: 'Results', icon: ClipboardList },
    { path: '/student/messages', label: 'Messages', short: 'Inbox', icon: MessageSquare },
    { path: '/student/profile', label: 'My Profile', short: 'Profile', icon: User },
  ];

  return <DashboardLayout navItems={navItems} title="Student Panel" bottomTabs={bottomTabs} />;
}