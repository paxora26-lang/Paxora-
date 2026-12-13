import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchStudentDashboard } from '@/lib/dashboardData';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';
import {
  CalendarDays, ClipboardList, MessageSquare, BookOpen, Monitor,
  Sparkles, Video, Library, TrendingUp, User, AlertCircle, Bell,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import FeeBalanceWidget from '@/components/fees/FeeBalanceWidget';
import PortalHero from '@/components/dashboard/PortalHero';
import QuickAccessGrid from '@/components/dashboard/QuickAccessGrid';
import SchoolBankInfoCard from '@/components/shared/SchoolBankInfoCard';
import { AppSummaryCard, AppSegmentedTabs, AppListCard } from '@/components/mobile';

export default function StudentDashboard() {
  const { currentUser } = useSchoolAuth();
  const { isFeatureAvailable } = useSchoolPlan();
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('tools');

  const { data: dash, isLoading } = useQuery({
    queryKey: ['dashboard-data-student', currentUser?.id],
    queryFn: () => fetchStudentDashboard(currentUser?.id, currentUser?.school_id),
    enabled: !!currentUser?.id && !!currentUser?.school_id,
    staleTime: 60000,
  });

  const myProfile = dash?.student || null;
  const myAttendance = dash?.attendance || [];
  const presentCount = myAttendance.filter((a) => a.status === 'present').length;
  const absentCount = myAttendance.filter((a) => a.status === 'absent').length;
  const pct = myAttendance.length ? Math.round((presentCount / myAttendance.length) * 100) : null;
  const myMessages = dash?.messages || [];

  const firstName = (myProfile?.full_name || currentUser?.full_name || 'there').split(' ')[0];

  const allQuickAccess = [
    { title: 'Attendance', subtitle: 'Check attendance', icon: CalendarDays, to: '/student/attendance' },
    { title: 'My Results', subtitle: 'View your grades', icon: ClipboardList, to: '/student/results' },
    { title: 'Messages', subtitle: 'Inbox & alerts', icon: MessageSquare, to: '/student/messages' },
    { title: 'Subjects', subtitle: 'My subjects', icon: BookOpen, to: '/student/subjects' },
    { title: 'Exams (CBT)', subtitle: 'Online exams', icon: Monitor, to: '/student/cbt' },
    ...(isFeatureAvailable('ai_coach') ? [{ title: 'AI Coach', subtitle: 'Academic coach', icon: Sparkles, to: '/student/coach' }] : []),
    ...(isFeatureAvailable('zoom') ? [{ title: 'Google Meet', subtitle: 'Live classes', icon: Video, to: '/student/zoom' }] : []),
    { title: 'Resources', subtitle: 'Books & notes', icon: Library, to: '/student/resources' },
    { title: 'My Progress', subtitle: 'Track progress', icon: TrendingUp, to: '/student/progress' },
    { title: 'Profile', subtitle: 'View & edit', icon: User, to: '/student/profile' },
  ];

  const quickAccess = allQuickAccess.filter(
    (i) => !search || i.title.toLowerCase().includes(search.toLowerCase())
  );

  if (!isLoading && dash && !myProfile) {
    return (
      <div className="p-12 text-center">
        <AlertCircle className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
        <p className="font-medium text-foreground">Profile Not Found</p>
        <p className="text-sm text-muted-foreground mt-1">Your student profile has not been set up. Contact the school admin.</p>
      </div>
    );
  }

  const sortedMessages = [...myMessages].sort(
    (a, b) => (new Date(b.created_date || 0).getTime() || 0) - (new Date(a.created_date || 0).getTime() || 0)
  );

  return (
    <div className="page-container">
      <PortalHero
        portalLabel="Student Portal"
        greeting={`Hello, ${firstName}`}
        subtitle={myProfile?.admission_number ? `ID · ${myProfile.admission_number}` : 'Have a great day ahead!'}
        searchValue={search}
        onSearchChange={setSearch}
        avatar={myProfile?.passport_url}
        firstLetter={firstName[0]}
        notificationCount={myMessages.length}
        avatarRoute="/student/profile"
        notificationRoute="/student/messages"
      />

      {isLoading ? (
        <div className="h-44 rounded-3xl skeleton" />
      ) : (
        <AppSummaryCard
          label="Attendance Standing"
          value={pct !== null ? `${pct}%` : 'No records'}
          subtitle={myProfile?.admission_number ? `Admission #${myProfile.admission_number}` : 'Term attendance overview'}
          metrics={[
            { label: 'Present', value: presentCount },
            { label: 'Absent', value: absentCount },
            { label: 'Notices', value: myMessages.length },
          ]}
          progress={
            pct !== null
              ? {
                  percent: pct,
                  label: 'Attendance goal',
                  rightLabel: `${pct}%`,
                }
              : undefined
          }
          actions={[
            { label: 'My Results', icon: ClipboardList, to: '/student/results', variant: 'primary' },
            { label: 'Exams (CBT)', icon: Monitor, to: '/student/cbt', variant: 'secondary' },
          ]}
        />
      )}

      <AppSegmentedTabs
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { value: 'tools', label: 'Quick Access' },
          { value: 'fees', label: 'Fees & Bank' },
          { value: 'notices', label: 'Notices', count: sortedMessages.length },
        ]}
      />

      {activeTab === 'tools' && (
        <div>
          {quickAccess.length > 0 ? (
            <QuickAccessGrid items={quickAccess} />
          ) : (
            <p className="text-sm text-muted-foreground py-8 text-center">No features match your search.</p>
          )}
        </div>
      )}

      {activeTab === 'fees' && (
        <div className="space-y-4">
          {myProfile && <FeeBalanceWidget studentId={myProfile.id} />}
          <SchoolBankInfoCard />
        </div>
      )}

      {activeTab === 'notices' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="section-title">Latest Notices</h2>
            <Link to="/student/messages" className="text-xs font-semibold text-primary hover:underline">
              All Messages
            </Link>
          </div>
          {sortedMessages.length === 0 ? (
            <div className="card text-center py-8 text-xs text-muted-foreground">No notices yet.</div>
          ) : (
            <div className="space-y-2">
              {sortedMessages.slice(0, 6).map((msg) => (
                <AppListCard
                  key={msg.id}
                  title={msg.title}
                  subtitle={msg.body}
                  icon={Bell}
                  iconBgClass="bg-primary/10 text-primary"
                  to="/student/messages"
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}