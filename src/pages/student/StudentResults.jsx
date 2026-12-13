import React, { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { useResultData } from '@/hooks/useResultData';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import ResultTemplate from '@/components/result/ResultTemplate';
import { Printer, ClipboardList, Lock } from 'lucide-react';
import SessionSelect from '@/components/shared/SessionSelect';
import { useSessions } from '@/hooks/useSessions';
import { downloadResultPdf } from '@/lib/downloadPdf';
import PageHeader from '@/components/shared/PageHeader';
import { AppSummaryCard, AppListCard } from '@/components/mobile';

export default function StudentResults() {
  const { currentUser } = useSchoolAuth();
  const [session, setSession] = useState('');
  const [term, setTerm] = useState('First Term');
  const printRef = useRef();

  const { settings, isLoading: settingsLoading } = useSchoolSettings();
  const { activeSessionName } = useSessions();
  const effectiveSession = session || activeSessionName;

  // Load ONLY the current student (1 record) instead of all students.
  const { data: myProfileArr = [] } = useQuery({
    queryKey: ['student', 'me', currentUser?.id],
    queryFn: () => base44.entities.Student.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
  });
  const myProfile = myProfileArr?.[0] || null;

  const { enrichedScores, totalScore, average, attendanceSummary, position, overallPosition, departmentPosition, subjectPositions, resultClassId } = useResultData({
    student: myProfile,
    studentId: myProfile?.id,
    classId: myProfile?.class_id,
    session: effectiveSession,
    term,
    settings,
  });

  // Load the class by resultClassId (historical) or current class_id (1 record).
  const effectiveClassId = resultClassId || myProfile?.class_id;
  const { data: classArr = [] } = useQuery({
    queryKey: ['class', 'byId', effectiveClassId],
    queryFn: () => base44.entities.Class.filter({ id: effectiveClassId }, undefined, 1),
    enabled: !!effectiveClassId,
  });
  const myClass = classArr?.[0] || null;

  // Load the student's department (1 record, if any).
  const { data: deptArr = [] } = useQuery({
    queryKey: ['department', 'byId', myProfile?.department_id],
    queryFn: () => base44.entities.Department.filter({ id: myProfile?.department_id }, undefined, 1),
    enabled: !!myProfile?.department_id,
  });
  const myDept = deptArr?.[0] || null;

  // Load the class teacher (1 staff member).
  const { data: teacherArr = [] } = useQuery({
    queryKey: ['staff', 'byId', myClass?.class_teacher_id],
    queryFn: () => base44.entities.StaffMember.filter({ id: myClass?.class_teacher_id }, undefined, 1),
    enabled: !!myClass?.class_teacher_id,
  });
  const staffMember = teacherArr?.[0] || null;

  if (!settings.result_visibility && !settingsLoading) {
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

  const section = myClass?.section || myProfile?.section;
  const template = section === 'Primary' ? settings.primary_template : settings.secondary_template;

  const resultData = {
    student: myProfile,
    myClass,
    myDept,
    staffMember,
    enrichedScores,
    attendanceSummary,
    totalScore,
    average,
    position,
    overallPosition,
    departmentPosition,
    subjectPositions,
    session: effectiveSession,
    term,
  };

  const handlePrint = () => {
    if (!printRef.current || enrichedScores.length === 0) return;
    downloadResultPdf(printRef.current, `result-${myProfile?.full_name || 'student'}.pdf`);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="My Results" subtitle="Academic performance report"
        actions={enrichedScores.length > 0 ? (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handlePrint}>
              <Printer className="w-4 h-4 mr-1" /> Print / Save PDF
            </Button>
          </div>
        ) : null}
      />

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Session</Label>
          <SessionSelect value={session || activeSessionName} onValueChange={setSession} />
        </div>
        <div className="space-y-2">
          <Label>Term</Label>
          <Select value={term} onValueChange={setTerm}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="First Term">First Term</SelectItem>
              <SelectItem value="Second Term">Second Term</SelectItem>
              <SelectItem value="Third Term">Third Term</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {enrichedScores.length === 0 ? (
        <div className="p-12 text-center bg-card rounded-2xl border border-border">
          <ClipboardList className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No results for this session/term yet</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="md:hidden space-y-3">
            <AppSummaryCard
              label={`${effectiveSession || 'Current Session'} · ${term}`}
              value={`${average}%`}
              subtitle={myClass ? `${myClass.name}${myClass.arm ? ` ${myClass.arm}` : ''} · Overall average` : 'Overall average'}
              metrics={[
                { label: 'Subjects', value: enrichedScores.length },
                { label: 'Total', value: totalScore },
                { label: 'Attendance', value: `${attendanceSummary.percentage}%` },
              ]}
              actions={[{ label: 'Print / Save PDF', icon: Printer, onClick: handlePrint }]}
            />
            <div className="space-y-2">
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
          </div>

          <div className="bg-card rounded-2xl border border-border overflow-x-auto shadow-sm">
            <div ref={printRef}>
              <ResultTemplate data={resultData} settings={settings} template={template} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}