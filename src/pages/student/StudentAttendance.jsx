import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { CalendarDays, CheckCircle2, XCircle } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { AppSummaryCard, AppListCard } from '@/components/mobile';

export default function StudentAttendance() {
  const { currentUser } = useSchoolAuth();

  // Load ONLY the current student (1 record) instead of all students.
  const { data: myProfileArr = [] } = useQuery({
    queryKey: ['student', 'me', currentUser?.id],
    queryFn: () => base44.entities.Student.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
  });
  const myProfile = myProfileArr?.[0] || null;

  const { data: myAttendance = [] } = useQuery({
    queryKey: ['attendance', myProfile?.id],
    queryFn: () => myProfile ? base44.entities.Attendance.filter({ student_id: myProfile.id }, '-date', 1000) : [],
    enabled: !!myProfile,
  });
  const sorted = [...myAttendance].sort((a, b) => b.date?.localeCompare(a.date || '') || 0);

  const presentCount = myAttendance.filter(a => a.status === 'present').length;
  const absentCount = myAttendance.filter(a => a.status === 'absent').length;
  const pct = myAttendance.length ? Math.round((presentCount / myAttendance.length) * 100) : 0;

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="My Attendance" subtitle="Full attendance history" />

      <AppSummaryCard
        label="Attendance Rate"
        value={`${pct}%`}
        subtitle={`${myAttendance.length} school days recorded`}
        metrics={[
          { label: 'Present', value: presentCount },
          { label: 'Absent', value: absentCount },
          { label: 'Total Days', value: myAttendance.length },
        ]}
        progress={{ percent: pct, label: 'Term standing', rightLabel: `${presentCount}/${myAttendance.length}` }}
      />

      {sorted.length === 0 ? (
        <div className="bg-card rounded-2xl border border-border p-12 text-center">
          <CalendarDays className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No attendance records yet</p>
        </div>
      ) : (
        <div className="space-y-2">
          {sorted.map(r => (
            <AppListCard
              key={r.id}
              icon={r.status === 'present' ? CheckCircle2 : XCircle}
              iconBgClass={r.status === 'present' ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-500'}
              title={r.date}
              statusText={r.status === 'present' ? 'Present' : 'Absent'}
              statusTone={r.status === 'present' ? 'success' : 'error'}
            />
          ))}
        </div>
      )}
    </div>
  );
}