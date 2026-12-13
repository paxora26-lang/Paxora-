import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchStaffDashboard } from '@/lib/dashboardData';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { usePermissions } from '@/hooks/usePermissions';
import { awardPoints, getToday, getCurrentMonthKey, calculateBonusAmount } from '@/lib/performanceRewards';
import {
  GraduationCap, CalendarDays, ClipboardList, MessageSquare, Monitor,
  FileText, Video, Wrench, BookMarked, Trophy, User, Bell,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatClassName } from '@/lib/classUtils';
import PortalHero from '@/components/dashboard/PortalHero';
import QuickAccessGrid from '@/components/dashboard/QuickAccessGrid';
import { useBranches } from '@/hooks/useBranches';
import { AppSummaryCard, AppSegmentedTabs, AppListCard } from '@/components/mobile';

export default function StaffDashboard() {
  const { currentUser } = useSchoolAuth();
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('actions');

  useEffect(() => {
    if (!currentUser?.id) return;
    let active = true;
    awardPoints(currentUser, 'daily_login', 'daily_login_' + getToday(), getToday()).then((res) => {
      if (active && res?.success) {
        queryClient.invalidateQueries({ queryKey: ['dashboard-data-staff'] });
      }
    });
    return () => { active = false; };
  }, [currentUser?.id, queryClient]);

  const { data: dash, isLoading } = useQuery({
    queryKey: ['dashboard-data-staff', currentUser?.id],
    queryFn: () => fetchStaffDashboard(currentUser?.id, currentUser?.school_id, currentUser?.login_id),
    enabled: !!currentUser?.id && !!currentUser?.school_id,
    staleTime: 60000,
  });

  const myStaffArr = dash?.staffProfile ? [dash.staffProfile] : [];
  const classes = dash?.classes || [];
  const students = dash?.students || [];
  const messages = dash?.messages || [];
  const myLogs = dash?.myLogs || [];
  const allMonthLogs = dash?.monthLogs || [];
  const config = dash?.rewardConfig ? [dash.rewardConfig] : [];

  const currentMonth = getCurrentMonthKey();
  const cfg = config[0] || {};
  const monthPoints = myLogs.filter((l) => l.month_key === currentMonth).reduce((s, l) => s + (l.points || 0), 0);
  const lifetimePoints = myLogs.reduce((s, l) => s + (l.points || 0), 0);
  const bonusAmount = calculateBonusAmount(monthPoints, cfg.bonus_levels || []);
  const progressPct = Math.min(100, Math.round((monthPoints / 1000) * 100));

  const teacherTotals = {};
  allMonthLogs.forEach((l) => { teacherTotals[l.staff_user_id] = (teacherTotals[l.staff_user_id] || 0) + l.points; });
  const ranked = Object.entries(teacherTotals).sort((a, b) => b[1] - a[1]);
  const myRank = myLogs.filter((l) => l.month_key === currentMonth).length > 0
    ? ranked.findIndex(([id]) => id === currentUser?.id) + 1
    : 0;
  const formatMonth = (mk) => {
    if (!mk) return '';
    const [y, m] = mk.split('-');
    return new Date(Number(y), Number(m) - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  };

  const myProfile = myStaffArr[0] || null;
  const { activeBranches } = useBranches();
  const branchId = myProfile?.branch_id || currentUser?.branch_id;
  const branchName = branchId ? activeBranches.find((b) => b.id === branchId)?.branch_name : null;
  const assignedClass = dash?.assignedClass || (myProfile ? classes.find((c) => c.class_teacher_id === myProfile.id) : null);
  const myStudents = assignedClass ? students.filter((s) => s.class_id === assignedClass.id) : [];
  const myMessages = messages.filter((m) => m.target === 'all' || m.target === 'staff');
  const isClassTeacher = !!assignedClass;
  const firstName = currentUser?.full_name?.split(' ')[0] || 'there';

  const allQuickAccess = [
    { title: 'My Students', subtitle: 'Class roster', icon: GraduationCap, to: '/staff/my-students' },
    { title: 'Attendance', subtitle: 'Take attendance', icon: CalendarDays, to: '/staff/attendance' },
    { title: 'Enter Scores', subtitle: 'Record scores', icon: ClipboardList, to: '/staff/scores' },
    { title: 'Messages', subtitle: 'Inbox', icon: MessageSquare, to: '/staff/messages' },
    { title: 'CBT Exams', subtitle: 'Online exams', icon: Monitor, to: '/staff/cbt' },
    { title: 'Result Preview', subtitle: 'Preview reports', icon: FileText, to: '/staff/result-preview' },
    { title: 'Google Meet', subtitle: 'Live classes', icon: Video, to: '/staff/zoom' },
    { title: 'Super Tools', subtitle: 'E-notes & more', icon: Wrench, to: '/staff/super-tools' },
    { title: 'Library', subtitle: 'Books', icon: BookMarked, to: '/staff/library' },
    { title: 'Performance', subtitle: 'Rewards & points', icon: Trophy, to: '/staff/performance' },
    { title: 'Profile', subtitle: 'View & edit', icon: User, to: '/staff/profile' },
  ].filter((item) => can(item.to));

  const quickAccess = allQuickAccess.filter(
    (i) => !search || i.title.toLowerCase().includes(search.toLowerCase())
  );

  const sortedMessages = [...myMessages].sort(
    (a, b) => (new Date(b.created_date || 0).getTime() || 0) - (new Date(a.created_date || 0).getTime() || 0)
  );

  /** @type {Array<{ label: string, icon: any, to: string, variant: 'primary' | 'secondary' }>} */
  const heroActions = /** @type {any} */ ([
    can('/staff/attendance') ? { label: 'Take Attendance', icon: CalendarDays, to: '/staff/attendance', variant: 'primary' } : null,
    can('/staff/scores') ? { label: 'Enter Scores', icon: ClipboardList, to: '/staff/scores', variant: 'secondary' } : null,
  ].filter(Boolean));

  const rewardsEnabled = cfg.enabled !== false;

  return (
    <div className="page-container">
      <PortalHero
        portalLabel="Staff Portal"
        greeting={`Hello, ${firstName}`}
        subtitle={isClassTeacher ? `Class Teacher · ${formatClassName(assignedClass)}` : 'Ready to inspire today?'}
        branchName={branchName}
        searchValue={search}
        onSearchChange={setSearch}
        firstLetter={firstName[0]}
        notificationCount={myMessages.length}
        avatarRoute="/staff/profile"
        notificationRoute="/staff/messages"
      />

      {isLoading ? (
        <div className="h-44 rounded-3xl skeleton" />
      ) : (
        <AppSummaryCard
          label={rewardsEnabled ? `Monthly Points · ${formatMonth(currentMonth)}` : 'Teaching Workspace'}
          value={rewardsEnabled ? `${monthPoints.toLocaleString()} pts` : `${classes.length} Classes`}
          subtitle={
            isClassTeacher
              ? `Class Teacher · ${formatClassName(assignedClass)} · ${myStudents.length} students`
              : `${classes.length} active classes · ${myMessages.length} notices`
          }
          badgeText={rewardsEnabled ? 'Rewards' : undefined}
          onBadgeClick={rewardsEnabled ? () => window.location.assign('/staff/performance') : undefined}
          metrics={[
            { label: 'Rank', value: myRank > 0 ? `#${myRank}` : '—' },
            { label: 'Bonus', value: bonusAmount > 0 ? `₦${bonusAmount.toLocaleString()}` : `${lifetimePoints} pts` },
            { label: isClassTeacher ? 'My Class' : 'Classes', value: isClassTeacher ? myStudents.length : classes.length },
          ]}
          progress={
            rewardsEnabled
              ? {
                  percent: progressPct,
                  label: 'Monthly target',
                  rightLabel: `${monthPoints} / 1,000 pts`,
                }
              : undefined
          }
          actions={heroActions}
        />
      )}

      <AppSegmentedTabs
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { value: 'actions', label: 'Tools' },
          ...(isClassTeacher ? [{ value: 'students', label: 'My Class', count: myStudents.length }] : []),
          { value: 'notices', label: 'Notices', count: sortedMessages.length },
        ]}
      />

      {activeTab === 'actions' && (
        <div className="space-y-4">
          {quickAccess.length > 0 ? (
            <QuickAccessGrid items={quickAccess} />
          ) : (
            <p className="text-sm text-muted-foreground py-8 text-center">No features match your search.</p>
          )}
        </div>
      )}

      {activeTab === 'students' && isClassTeacher && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="section-title">{formatClassName(assignedClass)} Roster</h2>
            <Link to="/staff/my-students" className="text-xs font-semibold text-primary hover:underline">
              Full Roster
            </Link>
          </div>
          {myStudents.length === 0 ? (
            <div className="card text-center py-8 text-xs text-muted-foreground">No students in your class yet.</div>
          ) : (
            <div className="space-y-2">
              {myStudents.slice(0, 8).map((s) => (
                <AppListCard
                  key={s.id}
                  title={s.full_name}
                  subtitle={s.admission_number}
                  icon={GraduationCap}
                  iconBgClass="bg-emerald-500/10 text-emerald-600"
                  to="/staff/my-students"
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'notices' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="section-title">School Notices</h2>
            <Link to="/staff/messages" className="text-xs font-semibold text-primary hover:underline">
              All Messages
            </Link>
          </div>
          {sortedMessages.length === 0 ? (
            <div className="card text-center py-8 text-xs text-muted-foreground">No messages yet.</div>
          ) : (
            <div className="space-y-2">
              {sortedMessages.slice(0, 6).map((msg) => (
                <AppListCard
                  key={msg.id}
                  title={msg.title}
                  subtitle={msg.body}
                  meta={msg.target}
                  icon={Bell}
                  iconBgClass="bg-primary/10 text-primary"
                  to="/staff/messages"
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}