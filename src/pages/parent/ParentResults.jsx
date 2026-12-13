import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { useResultData } from '@/hooks/useResultData';
import { useSessions } from '@/hooks/useSessions';
import SessionSelect from '@/components/shared/SessionSelect';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import ResultTemplate from '@/components/result/ResultTemplate';
import { BookOpen, Printer, AlertCircle, Lock, Loader2 } from 'lucide-react';
import { downloadResultPdf } from '@/lib/downloadPdf';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';
import { AppListCard } from '@/components/mobile';

function ChildResult({ child, classes, departments, staffList, settings }) {
  const { activeSessionName } = useSessions();
  const [session, setSession] = useState('');
  const [term, setTerm] = useState('First Term');
  const effectiveSession = session || activeSessionName;
  const [showTemplate, setShowTemplate] = useState(false);

  const { enrichedScores, totalScore, average, attendanceSummary, position, overallPosition, departmentPosition, subjectPositions, resultClassId } = useResultData({
    student: child,
    studentId: child.id,
    classId: child.class_id,
    session: effectiveSession, term, settings,
  });

  // Use the class the student was in when scores were recorded (historical),
  // so a promoted student's old report sheet shows the former class.
  const myClass = classes.find(c => c.id === (resultClassId || child.class_id));
  const myDept = departments.find(d => d.id === child.department_id);
  const classTeacher = staffList.find(s => s.id === myClass?.class_teacher_id);

  const section = myClass?.section || child.section;
  const templateKey = section === 'Primary' ? settings?.primary_template : settings?.secondary_template;

  const printRef = React.useRef(null);

  const handlePrint = () => {
    downloadResultPdf(printRef.current, `result-${child?.full_name || 'student'}.pdf`);
  };

  return (
    <div className="bg-card rounded-2xl border border-border p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-foreground truncate">{child.full_name}</h3>
          <p className="text-xs sm:text-sm text-muted-foreground truncate">
            {[formatClassName(myClass), child.admission_number].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex gap-2">
          <SessionSelect value={effectiveSession} onValueChange={setSession} />
          <Select value={term} onValueChange={setTerm}>
            <SelectTrigger className="w-full sm:w-36"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="First Term">First Term</SelectItem>
              <SelectItem value="Second Term">Second Term</SelectItem>
              <SelectItem value="Third Term">Third Term</SelectItem>
            </SelectContent>
          </Select>
          {enrichedScores.length > 0 && (
            <Button size="sm" variant="outline" className="col-span-2 sm:col-span-1 rounded-full h-10" onClick={() => setShowTemplate(v => !v)}>
              <BookOpen className="w-4 h-4 mr-1.5" /> {showTemplate ? 'Hide' : 'View'} Report Card
            </Button>
          )}
          {showTemplate && enrichedScores.length > 0 && (
            <Button size="sm" className="col-span-2 sm:col-span-1 rounded-full h-10" onClick={handlePrint}>
              <Printer className="w-4 h-4 mr-1.5" /> Print
            </Button>
          )}
        </div>
      </div>

      {/* Quick stats */}
      {enrichedScores.length > 0 && (
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="bg-muted/40 rounded-xl p-3">
            <p className="text-lg sm:text-xl font-bold text-primary tabular-nums">{average}%</p>
            <p className="text-[11px] text-muted-foreground">Average</p>
          </div>
          <div className="bg-muted/40 rounded-xl p-3">
            <p className="text-lg sm:text-xl font-bold text-foreground tabular-nums">{enrichedScores.length}</p>
            <p className="text-[11px] text-muted-foreground">Subjects</p>
          </div>
          <div className="bg-muted/40 rounded-xl p-3">
            <p className="text-lg sm:text-xl font-bold text-emerald-600 tabular-nums">{attendanceSummary.percentage}%</p>
            <p className="text-[11px] text-muted-foreground">Attendance</p>
          </div>
        </div>
      )}

      {/* Mobile subject score list */}
      {enrichedScores.length > 0 && !showTemplate && (
        <>
          <div className="md:hidden space-y-2">
            {enrichedScores.map(sc => (
              <AppListCard
                key={sc.id || sc.subjectName}
                title={sc.subjectName}
                subtitle={sc.remark || undefined}
                rightValue={`${sc.total}`}
                statusText={`Grade ${sc.grade}`}
                statusTone={sc.grade === 'A' ? 'success' : sc.grade === 'F' ? 'error' : 'neutral'}
              />
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left py-2 font-medium text-muted-foreground">Subject</th>
                  <th className="text-center py-2 font-medium text-muted-foreground">Total</th>
                  <th className="text-center py-2 font-medium text-muted-foreground">Grade</th>
                  <th className="text-left py-2 font-medium text-muted-foreground">Remark</th>
                </tr>
              </thead>
              <tbody>
                {enrichedScores.map(sc => (
                  <tr key={sc.id} className="border-b border-border/50">
                    <td className="py-2 font-medium">{sc.subjectName}</td>
                    <td className="text-center py-2 font-bold text-primary tabular-nums">{sc.total}</td>
                    <td className="text-center py-2">
                      <span className={`font-bold ${sc.grade === 'A' ? 'text-emerald-600' : sc.grade === 'F' ? 'text-red-500' : 'text-foreground'}`}>{sc.grade}</span>
                    </td>
                    <td className="py-2 text-muted-foreground text-xs">{sc.remark}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {enrichedScores.length === 0 && (
        <p className="text-sm text-muted-foreground text-center py-4">No scores recorded for this term yet.</p>
      )}

      {showTemplate && enrichedScores.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-white">
          <div ref={printRef}>
            <ResultTemplate
              template={templateKey || 'classic'}
              settings={settings}
              data={{
                student: child, myClass, myDept,
                staffMember: classTeacher,
                enrichedScores, attendanceSummary,
                totalScore, average, position,
                overallPosition, departmentPosition, subjectPositions,
                session: effectiveSession, term,
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function ParentResults() {
  const { currentUser } = useSchoolAuth();
  const { settings, isLoading: settingsLoading } = useSchoolSettings();

  // Load ONLY the current parent (1 record) instead of all parents.
  const { data: parentArr = [], isLoading: parentLoading } = useQuery({
    queryKey: ['parent', 'me', currentUser?.id],
    queryFn: () => base44.entities.Parent.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
  });
  const myProfile = parentArr?.[0] || null;

  // Load ONLY the parent's children (1-5 records) via their student_ids.
  const childIds = myProfile?.student_ids || [];
  const { data: myChildren = [], isLoading: childrenLoading } = useQuery({
    queryKey: ['students', 'byIds', childIds.join(',')],
    queryFn: () => base44.entities.Student.filter({ id: { $in: childIds } }, 'full_name', 100),
    enabled: childIds.length > 0,
  });

  // Load classes & staff so promoted children's historical resultClassId resolves cleanly.
  const deptIds = [...new Set((myChildren || []).map(c => c.department_id).filter(Boolean))];

  const { data: classes = [] } = useQuery({
    queryKey: ['classes', 'allForParentResults'],
    queryFn: () => base44.entities.Class.list('name', 200),
    enabled: myChildren.length > 0,
  });
  const { data: departments = [] } = useQuery({
    queryKey: ['departments', 'byIds', deptIds.join(',')],
    queryFn: () => deptIds.length > 0 ? base44.entities.Department.filter({ id: { $in: deptIds } }, undefined, 100) : [],
    enabled: deptIds.length > 0,
  });

  const teacherIds = [...new Set((classes || []).map(c => c.class_teacher_id).filter(Boolean))];
  const { data: staffList = [] } = useQuery({
    queryKey: ['staff', 'byIds', teacherIds.join(',')],
    queryFn: () => teacherIds.length > 0 ? base44.entities.StaffMember.filter({ id: { $in: teacherIds } }, undefined, 200) : [],
    enabled: teacherIds.length > 0,
  });

  if (parentLoading || settingsLoading || (childIds.length > 0 && childrenLoading)) {
    return (
      <div className="p-12 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!settings?.result_visibility) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
          <Lock className="w-8 h-8 text-muted-foreground" />
        </div>
        <h2 className="text-xl font-bold text-foreground">Results Not Available</h2>
        <p className="text-muted-foreground text-sm mt-2">Results are currently not released. Please check back later.</p>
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
      <PageHeader title="Report Cards" subtitle="View academic results for your children" />
      {myChildren.length === 0 ? (
        <p className="text-muted-foreground">No children linked. Contact admin.</p>
      ) : (
        myChildren.map(child => (
          <ChildResult key={child.id} child={child} classes={classes} departments={departments} staffList={staffList} settings={settings} />
        ))
      )}
    </div>
  );
}