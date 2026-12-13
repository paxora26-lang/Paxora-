import React, { useMemo, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { fetchAdminDashboard } from '@/lib/dashboardData';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { usePermissions } from '@/hooks/usePermissions';
import { pingSupabase } from '@/lib/supabaseKeepAlive';
import {
  Users,
  GraduationCap,
  CalendarDays,
  DollarSign,
  ClipboardList,
  MessageSquare,
  UserPlus,
} from 'lucide-react';
import StatCard from '@/components/dashboard/StatCard';
import EmailDeliveryLog from '@/components/dashboard/EmailDeliveryLog';
import SubscriptionUsageWidget from '@/components/subscription/SubscriptionUsageWidget';
import SmsBalanceWidget from '@/components/dashboard/SmsBalanceWidget';
import { getAllLimits } from '@/lib/subscriptionLimits';
import BranchOverview from '@/components/dashboard/BranchOverview';
import SectionDonutChart from '@/components/dashboard/SectionDonutChart';
import { AppSummaryCard, AppSegmentedTabs, AppListCard } from '@/components/mobile';

export default function AdminDashboard() {
  const { currentUser } = useSchoolAuth();
  const { can } = usePermissions();
  const [activeTab, setActiveTab] = useState('overview');
  const today = new Date().toISOString().split('T')[0];

  useEffect(() => { pingSupabase(); }, []);

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-data', currentUser?.school_id],
    queryFn: () => fetchAdminDashboard(currentUser?.id, currentUser?.school_id),
    enabled: !!currentUser?.id && !!currentUser?.school_id,
    staleTime: 60000,
  });

  const students = data?.students || [];
  const staff = data?.staff || [];
  const attendance = data?.attendance || [];
  const studentCount = data?.studentCount ?? 0;
  const staffCount = data?.staffCount ?? 0;
  const classCount = data?.classCount ?? data?.classes?.length ?? 0;
  const departmentCount = data?.departmentCount ?? data?.departments?.length ?? 0;
  const parentCount = data?.parentCount ?? 0;
  const branchCount = data?.branchCount ?? 0;
  const adminUser = data?.adminUser || null;
  const branches = data?.branches || [];
  /** @type {Record<string, number>} */
  const branchStudentCounts = data?.branchStudentCounts || {};

  const limits = useMemo(() => getAllLimits(adminUser), [adminUser]);
  const usage = useMemo(() => ({
    students: studentCount,
    staff: staffCount,
    parents: parentCount,
    branches: branchCount,
  }), [studentCount, staffCount, parentCount, branchCount]);

  const presentToday = data?.presentToday ?? attendance.filter((a) => a.status === 'present').length;
  const absentToday = data?.absentToday ?? attendance.filter((a) => a.status === 'absent').length;
  const totalAttendance = presentToday + absentToday;
  const attendanceRate = totalAttendance > 0 ? Math.round((presentToday / totalAttendance) * 100) : null;

  const sectionData = useMemo(() => {
    const sc = data?.sectionCounts || {};
    return [
      { name: 'Primary', value: sc['Primary'] || 0 },
      { name: 'Junior Secondary', value: sc['Junior Secondary'] || 0 },
      { name: 'Senior Secondary', value: sc['Senior Secondary'] || 0 },
    ].filter((d) => d.value > 0);
  }, [data?.sectionCounts]);

  const studentLimit = limits?.students || 0;
  const capacityPct = studentLimit > 0 ? Math.min(100, Math.round((studentCount / studentLimit) * 100)) : 0;

  const quickShortcuts = [
    { label: 'Students', to: '/admin/students', icon: GraduationCap },
    { label: 'Attendance', to: '/admin/attendance', icon: CalendarDays },
    { label: 'Results', to: '/admin/results', icon: ClipboardList },
    { label: 'Fees', to: '/admin/fees', icon: DollarSign },
    { label: 'Messages', to: '/admin/messages', icon: MessageSquare },
  ].filter((item) => can(item.to));

  /** @type {Array<{ label: string, icon: any, to: string, variant: 'primary' | 'secondary' }>} */
  const primaryActions = /** @type {any} */ ([
    can('/admin/attendance') ? { label: 'Attendance', icon: CalendarDays, to: '/admin/attendance', variant: 'primary' } : null,
    can('/admin/add-student')
      ? { label: 'Add Student', icon: UserPlus, to: '/admin/add-student', variant: 'secondary' }
      : can('/admin/results')
      ? { label: 'Results', icon: ClipboardList, to: '/admin/results', variant: 'secondary' }
      : null,
  ].filter(Boolean));

  return (
    <div className="page-container">
      {/* Dark School Snapshot Card */}
      {isLoading ? (
        <div className="h-48 rounded-3xl skeleton" />
      ) : (
        <AppSummaryCard
          label={`School Overview · ${today}`}
          value={`${studentCount.toLocaleString()} Students`}
          subtitle={
            attendanceRate !== null
              ? `${presentToday} present · ${absentToday} absent today (${attendanceRate}%)`
              : `${classCount} classes · ${departmentCount} departments`
          }
          metrics={[
            { label: 'Staff', value: staffCount },
            { label: 'Classes', value: classCount },
            { label: 'Parents', value: parentCount },
          ]}
          progress={
            studentLimit > 0
              ? {
                  percent: capacityPct,
                  label: 'Student quota',
                  rightLabel: `${studentCount} / ${studentLimit}`,
                }
              : undefined
          }
          actions={primaryActions}
        />
      )}

      {/* Quick Action Strip */}
      {quickShortcuts.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {quickShortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="min-h-[44px] flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-card border border-border/80 hover:border-primary/40 hover:bg-muted/30 transition-colors shrink-0"
              >
                <Icon className="w-4 h-4 text-primary shrink-0" />
                <span className="text-xs font-semibold text-foreground whitespace-nowrap">{item.label}</span>
              </Link>
            );
          })}
        </div>
      )}

      {/* Segmented Dashboard Views */}
      <AppSegmentedTabs
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { value: 'overview', label: 'Overview' },
          { value: 'attendance', label: 'Attendance & Sections' },
          { value: 'people', label: 'Recent People', count: students.length + staff.length },
          { value: 'usage', label: 'Plan & SMS' },
        ]}
      />

      {activeTab === 'overview' && (
        <div className="space-y-5">
          {isLoading ? (
            <div className="card-grid grid-cols-2 lg:grid-cols-4">
              {[...Array(4)].map((_, i) => <div key={i} className="card h-24 skeleton" />)}
            </div>
          ) : (
            <div className="card-grid grid-cols-2 lg:grid-cols-4">
              <StatCard title="Students" value={studentCount} icon={GraduationCap} subtext="Active enrollment" />
              <StatCard title="Staff" value={staffCount} icon={Users} subtext="Academic & admin" />
              <StatCard title="Present Today" value={presentToday} icon={CalendarDays} subtext={`${absentToday} absent`} />
              <StatCard title="Classes" value={classCount} icon={ClipboardList} subtext={`${departmentCount} departments`} />
            </div>
          )}

          {!isLoading && branches.length > 0 && (
            <BranchOverview branches={branches} branchCounts={branchStudentCounts} totalStudents={studentCount} />
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <SectionDonutChart data={sectionData} total={studentCount} />

            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="section-title">Recent Students</h2>
                {can('/admin/students') && (
                  <Link to="/admin/students" className="text-xs font-semibold text-primary hover:underline">
                    See all
                  </Link>
                )}
              </div>
              {isLoading ? (
                <div className="space-y-2">{[...Array(3)].map((_, i) => <div key={i} className="h-16 rounded-2xl skeleton" />)}</div>
              ) : students.length === 0 ? (
                <div className="card text-center py-8 text-xs text-muted-foreground">No students added yet.</div>
              ) : (
                <div className="space-y-2">
                  {students.slice(0, 4).map((s) => (
                    <AppListCard
                      key={s.id}
                      title={s.full_name}
                      subtitle={s.admission_number}
                      icon={GraduationCap}
                      iconBgClass="bg-emerald-500/10 text-emerald-600"
                      to={can('/admin/students') ? '/admin/students' : undefined}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'attendance' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="card text-center">
              <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{presentToday}</p>
              <p className="text-xs text-muted-foreground mt-1">Present · {today}</p>
            </div>
            <div className="card text-center">
              <p className="text-3xl font-bold text-destructive tabular-nums">{absentToday}</p>
              <p className="text-xs text-muted-foreground mt-1">Absent · {today}</p>
            </div>
          </div>
          <SectionDonutChart data={sectionData} total={studentCount} />
          {!isLoading && branches.length > 0 && (
            <BranchOverview branches={branches} branchCounts={branchStudentCounts} totalStudents={studentCount} />
          )}
        </div>
      )}

      {activeTab === 'people' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="section-title">Recent Students</h2>
              {can('/admin/students') && (
                <Link to="/admin/students" className="text-xs font-semibold text-primary hover:underline">See all</Link>
              )}
            </div>
            {students.length === 0 ? (
              <div className="card text-center py-8 text-xs text-muted-foreground">No students added yet.</div>
            ) : (
              <div className="space-y-2">
                {students.slice(0, 6).map((s) => (
                  <AppListCard
                    key={s.id}
                    title={s.full_name}
                    subtitle={s.admission_number}
                    icon={GraduationCap}
                    iconBgClass="bg-emerald-500/10 text-emerald-600"
                    to={can('/admin/students') ? '/admin/students' : undefined}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="section-title">Recent Staff</h2>
              {can('/admin/staff') && (
                <Link to="/admin/staff" className="text-xs font-semibold text-primary hover:underline">See all</Link>
              )}
            </div>
            {staff.length === 0 ? (
              <div className="card text-center py-8 text-xs text-muted-foreground">No staff added yet.</div>
            ) : (
              <div className="space-y-2">
                {staff.slice(0, 6).map((s) => (
                  <AppListCard
                    key={s.id}
                    title={s.full_name}
                    subtitle={s.email}
                    icon={Users}
                    iconBgClass="bg-primary/10 text-primary"
                    to={can('/admin/staff') ? '/admin/staff' : undefined}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'usage' && (
        <div className="space-y-4">
          {isLoading ? (
            <div className="card h-28 skeleton" />
          ) : (
            <SubscriptionUsageWidget limits={limits} usage={usage} />
          )}
          <SmsBalanceWidget />
          <EmailDeliveryLog />
        </div>
      )}
    </div>
  );
}