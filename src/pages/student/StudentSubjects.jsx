import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { listAll } from '@/lib/entityPagination';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { BookOpen } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { isSubjectRelevant } from '@/lib/subjectUtils';
import { AppListCard } from '@/components/mobile';

export default function StudentSubjects() {
  const { currentUser } = useSchoolAuth();

  // Load ONLY the current student (1 record) instead of all students.
  const { data: myProfileArr = [] } = useQuery({
    queryKey: ['student', 'me', currentUser?.id],
    queryFn: () => base44.entities.Student.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
  });
  const myProfile = myProfileArr?.[0] || null;
  const { data: subjects = [] } = useQuery({ queryKey: ['subjects'], queryFn: () => listAll(base44.entities.Subject) });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => listAll(base44.entities.Department) });

  const mySubjects = subjects.filter(sub =>
    isSubjectRelevant(sub, myProfile?.section, myProfile?.department_id)
  );

  const getDeptName = (id) => departments.find(d => d.id === id)?.name || null;

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="My Subjects" subtitle={`${mySubjects.length} subjects for your class`} />

      {mySubjects.length === 0 ? (
        <div className="p-12 text-center bg-card rounded-2xl border border-border">
          <BookOpen className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No subjects assigned yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {mySubjects.map(s => (
            <AppListCard
              key={s.id}
              icon={BookOpen}
              iconBgClass="bg-primary/10 text-primary"
              title={s.name}
              subtitle={[s.section, s.department_id ? getDeptName(s.department_id) : null].filter(Boolean).join(' · ')}
            />
          ))}
        </div>
      )}
    </div>
  );
}