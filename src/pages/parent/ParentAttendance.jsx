import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { CheckCircle2, XCircle, AlertCircle, Loader2 } from 'lucide-react';
import { format, isValid, parseISO } from 'date-fns';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';
import { AppSummaryCard, AppListCard } from '@/components/mobile';

function formatAttendanceDate(val) {
  if (!val) return '—';
  const d = typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val) ? parseISO(val) : new Date(val);
  return isValid(d) ? format(d, 'PPP') : String(val);
}

function ChildAttendance({ child, classes }) {
  const { data: attendance = [] } = useQuery({
    queryKey: ['attendance', child.id],
    queryFn: () => base44.entities.Attendance.filter({ student_id: child.id }, '-date', 1000),
  });

  const myClass = classes.find(c => c.id === child.class_id);
  const sorted = [...attendance].sort((a, b) => (new Date(b.date || 0).getTime() || 0) - (new Date(a.date || 0).getTime() || 0));
  const present = attendance.filter(a => a.status === 'present').length;
  const absent = attendance.filter(a => a.status === 'absent').length;
  const total = attendance.length;
  const pct = total ? Math.round((present / total) * 100) : 0;

  return (
    <div className="space-y-3">
      <AppSummaryCard
        label={child.full_name}
        value={`${pct}%`}
        subtitle={[formatClassName(myClass), child.admission_number].filter(Boolean).join(' · ')}
        metrics={[
          { label: 'Present', value: present },
          { label: 'Absent', value: absent },
          { label: 'Total', value: total },
        ]}
        progress={{ percent: pct, label: 'Attendance rate', rightLabel: `${present}/${total}` }}
      />

      {sorted.length === 0 ? (
        <div className="bg-card rounded-2xl border border-border p-6 text-center text-sm text-muted-foreground">
          No attendance records yet.
        </div>
      ) : (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
          {sorted.map(rec => (
            <AppListCard
              key={rec.id}
              icon={rec.status === 'present' ? CheckCircle2 : XCircle}
              iconBgClass={rec.status === 'present' ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-500'}
              title={formatAttendanceDate(rec.date)}
              statusText={rec.status === 'present' ? 'Present' : 'Absent'}
              statusTone={rec.status === 'present' ? 'success' : 'error'}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function ParentAttendance() {
  const { currentUser } = useSchoolAuth();

  // Load ONLY the current parent (1 record) instead of all parents.
  const { data: parentArr = [], isLoading: parentLoading } = useQuery({
    queryKey: ['parent', 'me', currentUser?.id],
    queryFn: () => base44.entities.Parent.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
  });
  const myProfile = parentArr?.[0] || null;

  // Load ONLY the parent's children via their student_ids.
  const childIds = myProfile?.student_ids || [];
  const { data: myChildren = [], isLoading: childrenLoading } = useQuery({
    queryKey: ['students', 'byIds', childIds.join(',')],
    queryFn: () => childIds.length > 0 ? base44.entities.Student.filter({ id: { $in: childIds } }, 'full_name', 100) : [],
    enabled: childIds.length > 0,
  });

  // Load ONLY the classes for the children (small collection).
  const classIds = [...new Set((myChildren || []).map(c => c.class_id).filter(Boolean))];
  const { data: classes = [] } = useQuery({
    queryKey: ['classes', 'byIds', classIds.join(',')],
    queryFn: () => classIds.length > 0 ? base44.entities.Class.filter({ id: { $in: classIds } }, undefined, 100) : [],
    enabled: classIds.length > 0,
  });

  if (parentLoading || (childIds.length > 0 && childrenLoading)) {
    return (
      <div className="p-12 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!myProfile) return (
    <div className="p-12 text-center">
      <AlertCircle className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
      <p className="text-muted-foreground">Profile not set up. Contact admin.</p>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Attendance" subtitle="Track daily attendance records for your children" />
      {myChildren.length === 0 ? (
        <p className="text-muted-foreground">No children linked. Contact admin.</p>
      ) : (
        myChildren.map(child => <ChildAttendance key={child.id} child={child} classes={classes} />)
      )}
    </div>
  );
}