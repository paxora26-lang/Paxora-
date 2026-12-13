import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchParentDashboard } from '@/lib/dashboardData';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { GraduationCap, CalendarDays, BookOpen, Bell, AlertCircle, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import FeeBalanceWidget from '@/components/fees/FeeBalanceWidget';
import { formatClassName } from '@/lib/classUtils';
import SchoolBankInfoCard from '@/components/shared/SchoolBankInfoCard';
import ParentGmailPrompt from '@/components/parent/ParentGmailPrompt';
import { AppSummaryCard, AppSegmentedTabs, AppListCard } from '@/components/mobile';

export default function ParentDashboard() {
  const { currentUser } = useSchoolAuth();
  const [selectedChildId, setSelectedChildId] = useState('');

  const { data: dash, isLoading } = useQuery({
    queryKey: ['dashboard-data-parent', currentUser?.id],
    queryFn: () => fetchParentDashboard(currentUser?.id, currentUser?.school_id),
    enabled: !!currentUser?.id && !!currentUser?.school_id,
    staleTime: 60000,
  });

  const myProfile = dash?.parent || null;
  const myChildren = dash?.students || [];
  const classes = dash?.classes || [];
  const scores = dash?.scores || [];
  const attendance = dash?.attendance || [];
  const messages = dash?.messages || [];

  const activeChild = useMemo(() => {
    if (myChildren.length === 0) return null;
    return myChildren.find((c) => c.id === selectedChildId) || myChildren[0];
  }, [myChildren, selectedChildId]);

  const notifications = [...messages]
    .sort((a, b) => (new Date(b.created_date || 0).getTime() || 0) - (new Date(a.created_date || 0).getTime() || 0))
    .slice(0, 5);

  const childStats = useMemo(() => {
    if (!activeChild) return null;
    const cls = classes.find((c) => c.id === activeChild.class_id);
    const childScores = scores.filter((sc) => sc.student_id === activeChild.id);
    const childAttendance = attendance.filter((a) => a.student_id === activeChild.id);
    const presentDays = childAttendance.filter((a) => a.status === 'present').length;
    const totalDays = childAttendance.length;
    const attendancePct = totalDays ? Math.round((presentDays / totalDays) * 100) : null;
    const avgScore = childScores.length
      ? Math.round(childScores.reduce((s, r) => s + (r.total || 0), 0) / childScores.length)
      : null;

    return {
      className: formatClassName(cls) || 'Unassigned Class',
      attendancePct,
      avgScore,
      presentDays,
      totalDays,
    };
  }, [activeChild, classes, scores, attendance]);

  if (!isLoading && dash && !myProfile) {
    return (
      <div className="p-12 text-center">
        <AlertCircle className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
        <p className="font-medium text-foreground">Profile Not Found</p>
        <p className="text-sm text-muted-foreground mt-1">Your parent profile has not been set up. Contact the school admin.</p>
      </div>
    );
  }

  return (
    <div className="page-container">
      {myProfile && !myProfile.gmail && <ParentGmailPrompt parentId={myProfile.id} />}

      {/* Multi-Child Pill Switcher */}
      {myChildren.length > 1 && activeChild && (
        <AppSegmentedTabs
          value={activeChild.id}
          onChange={setSelectedChildId}
          items={myChildren.map((child) => ({
            value: child.id,
            label: child.full_name?.split(' ')[0] || 'Child',
          }))}
        />
      )}

      {/* Selected Child Snapshot Card */}
      {isLoading ? (
        <div className="h-44 rounded-3xl skeleton" />
      ) : activeChild && childStats ? (
        <AppSummaryCard
          label={`${activeChild.full_name} · ${childStats.className}`}
          value={childStats.avgScore !== null ? `${childStats.avgScore}% Avg` : childStats.attendancePct !== null ? `${childStats.attendancePct}% Attend` : 'Active Student'}
          subtitle={`Admission #${activeChild.admission_number || '—'}`}
          metrics={[
            { label: 'Average', value: childStats.avgScore !== null ? `${childStats.avgScore}%` : '—' },
            { label: 'Attendance', value: childStats.attendancePct !== null ? `${childStats.attendancePct}%` : '—' },
            { label: 'Alerts', value: messages.length },
          ]}
          progress={
            childStats.attendancePct !== null
              ? {
                  percent: childStats.attendancePct,
                  label: 'Attendance standing',
                  rightLabel: `${childStats.presentDays}/${childStats.totalDays} days`,
                }
              : undefined
          }
          actions={[
            { label: 'Report Cards', icon: BookOpen, to: '/parent/results', variant: 'primary' },
            { label: 'Attendance', icon: CalendarDays, to: '/parent/attendance', variant: 'secondary' },
          ]}
        />
      ) : (
        <div className="card text-center py-8 text-sm text-muted-foreground">
          No children linked to your account yet. Contact the school administrator.
        </div>
      )}

      {/* Quick Shortcuts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { to: '/parent/results', label: 'Report Cards', icon: BookOpen },
          { to: '/parent/attendance', label: 'Attendance', icon: CalendarDays },
          { to: '/parent/notifications', label: 'Notices', icon: Bell },
          { to: '/parent/profile', label: 'My Profile', icon: User },
        ].map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="min-h-[56px] flex items-center gap-3 rounded-2xl border border-border/80 bg-card px-4 py-3 hover:border-primary/40 hover:bg-muted/20 transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-muted/70 text-foreground flex items-center justify-center shrink-0">
              <Icon className="w-4 h-4" />
            </div>
            <span className="text-xs sm:text-sm font-semibold text-foreground truncate">{label}</span>
          </Link>
        ))}
      </div>

      {/* Fee Balance for Active Child */}
      {activeChild && <FeeBalanceWidget studentId={activeChild.id} />}

      {/* All Children Summary if multiple */}
      {myChildren.length > 1 && (
        <div className="space-y-2.5">
          <h2 className="section-title px-1">All Children</h2>
          <div className="space-y-2">
            {myChildren.map((child) => {
              const cls = classes.find((c) => c.id === child.class_id);
              const childScores = scores.filter((sc) => sc.student_id === child.id);
              const avgScore = childScores.length
                ? Math.round(childScores.reduce((s, r) => s + (r.total || 0), 0) / childScores.length)
                : null;
              return (
                <AppListCard
                  key={child.id}
                  title={child.full_name}
                  subtitle={formatClassName(cls) || 'Unknown Class'}
                  meta={child.admission_number}
                  icon={GraduationCap}
                  iconBgClass="bg-primary/10 text-primary"
                  rightValue={avgScore !== null ? `${avgScore}%` : undefined}
                  rightMeta={avgScore !== null ? 'Avg' : undefined}
                  onClick={() => setSelectedChildId(child.id)}
                  showChevron
                />
              );
            })}
          </div>
        </div>
      )}

      <SchoolBankInfoCard />

      {/* Recent School Notices */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="section-title">Recent School Notices</h2>
          <Link to="/parent/notifications" className="text-xs font-semibold text-primary hover:underline">
            See all
          </Link>
        </div>
        {isLoading ? (
          <div className="space-y-2">{[...Array(2)].map((_, i) => <div key={i} className="h-16 rounded-2xl skeleton" />)}</div>
        ) : notifications.length === 0 ? (
          <div className="card text-center py-8 text-xs text-muted-foreground">No notifications yet.</div>
        ) : (
          <div className="space-y-2">
            {notifications.map((msg) => (
              <AppListCard
                key={msg.id}
                title={msg.title}
                subtitle={msg.body}
                meta={msg.created_date && !isNaN(new Date(msg.created_date).getTime()) ? new Date(msg.created_date).toLocaleDateString() : undefined}
                icon={Bell}
                iconBgClass="bg-amber-500/10 text-amber-600"
                to="/parent/notifications"
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}