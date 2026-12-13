import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { GraduationCap, AlertCircle } from 'lucide-react';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';
import { supabaseRead } from '@/lib/supabaseClientRead';
import { AppSearchFilterBar, AppListCard } from '@/components/mobile';

export default function MyStudents() {
  const { currentUser } = useSchoolAuth();
  const [search, setSearch] = useState('');

  // Load ONLY the current staff member (1 record) instead of all staff.
  // Falls back to matching by email/login_id when the user_id match fails
  // (login may resolve LoginCredential.id instead of SchoolUser.id during
  // credit exhaustion, which breaks the user_id filter).
  const { data: staffList = [], isLoading: loadingStaff } = useQuery({
    queryKey: ['staff', 'me', currentUser?.id, currentUser?.login_id],
    queryFn: async () => {
      let arr = await base44.entities.StaffMember.filter({ user_id: currentUser?.id });
      if (!arr || arr.length === 0) {
        arr = await base44.entities.StaffMember.filter({ email: currentUser?.login_id });
      }
      return arr || [];
    },
    enabled: !!currentUser?.id,
  });
  const myProfile = staffList[0] || null;
  // Query the assigned class directly by class_teacher_id via supabaseRead,
  // bypassing the data proxy's branch_id injection.  Class is branch-scoped,
  // so the data proxy filters by the staff session's branch_id — which
  // excludes the assigned class when it's in a different branch, causing
  // "No Class Assigned" even though the teacher IS assigned.
  const { data: assignedClass = null, isLoading: loadingClass } = useQuery({
    queryKey: ['class', 'byTeacher', myProfile?.id],
    queryFn: async () => {
      const arr = await supabaseRead('Class', {
        filter: { class_teacher_id: myProfile.id },
        limit: 1,
        schoolId: currentUser?.school_id,
      });
      return arr?.[0] || null;
    },
    enabled: !!myProfile?.id,
  });

  // Load ONLY students in the assigned class (~30-50) instead of all
  // students in the school (potentially thousands).
  const { data: myStudents = [], isLoading: loadingStudents } = useQuery({
    queryKey: ['students', 'byClass', assignedClass?.id],
    queryFn: () => base44.entities.Student.filter({ class_id: assignedClass?.id }),
    enabled: !!assignedClass?.id,
  });
  // Departments is a small collection — safe to load all.
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list() });

  const getDeptName = (id) => departments.find(d => d.id === id)?.name || '—';

  const filtered = myStudents.filter(s =>
    s.full_name?.toLowerCase().includes(search.toLowerCase()) ||
    s.admission_number?.toLowerCase().includes(search.toLowerCase())
  );

  if (loadingStaff || (myProfile && loadingClass)) {
    return (
      <div className="p-12 text-center">
        <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin mx-auto mb-3" />
        <p className="text-sm text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!assignedClass) {
    return (
      <div className="p-12 text-center">
        <AlertCircle className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
        <p className="font-medium text-foreground">No Class Assigned</p>
        <p className="text-sm text-muted-foreground mt-1">You need to be assigned as a class teacher to view students.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="My Students"
        subtitle={<span>Class: <span className="font-medium text-primary">{formatClassName(assignedClass)}</span> · {myStudents.length} students</span>}
      />

      <AppSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search by name or admission no..."
      />

      {loadingStudents ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-20 rounded-2xl border border-border bg-card animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-12 text-center bg-card rounded-2xl border border-border">
          <GraduationCap className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">{search ? 'No students match your search' : 'No students in this class'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map(s => (
            <AppListCard
              key={s.id}
              title={s.full_name}
              subtitle={[s.admission_number, s.section, s.department_id ? getDeptName(s.department_id) : null].filter(Boolean).join(' · ')}
              rightValue={s.gender || undefined}
              iconBgClass="bg-emerald-50 text-emerald-700"
            />
          ))}
        </div>
      )}
    </div>
  );
}