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
import { Printer, AlertCircle, ArrowLeft, GraduationCap } from 'lucide-react';
import SessionSelect from '@/components/shared/SessionSelect';
import { useSessions } from '@/hooks/useSessions';
import { downloadResultPdf } from '@/lib/downloadPdf';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';
import { loadTeacherProfileAndClasses } from '@/lib/staffClassLookup';

function StudentPreview({ student, session, term, settings, classes, departments, staffList }) {
  const printRef = useRef();

  const { enrichedScores, totalScore, average, attendanceSummary, position, overallPosition, departmentPosition, subjectPositions, resultClassId } = useResultData({
    student,
    studentId: student?.id, classId: student?.class_id, session, term, settings,
  });

  // Use the historical class (from the score records) so a promoted student's
  // old report sheet shows the former class, not their current class.
  const myClass = classes.find(c => c.id === (resultClassId || student?.class_id));
  const myDept = departments.find(d => d.id === student?.department_id);
  const staffMember = staffList.find(s => s.id === myClass?.class_teacher_id);
  const section = myClass?.section || student?.section;
  const template = section === 'Primary' ? (settings?.primary_template || 'classic') : (settings?.secondary_template || 'modern');

  const handleDownloadPdf = () => {
    if (!printRef.current) return;
    const filename = `${student?.full_name?.replace(/\s+/g, '_')}_${term.replace(/\s+/g, '_')}_${session}_Report.pdf`;
    downloadResultPdf(printRef.current, filename);
  };

  const resultData = { student, myClass, myDept, staffMember, enrichedScores, attendanceSummary, totalScore, average, position, overallPosition, departmentPosition, subjectPositions, session, term };

  if (enrichedScores.length === 0) {
    return <div className="p-8 text-center text-muted-foreground bg-card rounded-xl border border-border">No scores recorded for {student?.full_name} in {session} — {term}</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={handleDownloadPdf}>
          <Printer className="w-4 h-4 mr-1" />Print / Save PDF
        </Button>
      </div>
      <div className="bg-card rounded-xl border border-border overflow-hidden shadow">
        <div ref={printRef}>
          <ResultTemplate data={resultData} settings={settings} template={template} />
        </div>
      </div>
    </div>
  );
}

export default function ResultPreview() {
  const { currentUser } = useSchoolAuth();
  const { settings } = useSchoolSettings();
  const { activeSessionName } = useSessions();
  const [session, setSession] = useState('');
  const [term, setTerm] = useState('First Term');
  const effectiveSession = session || activeSessionName;
  const [selectedStudent, setSelectedStudent] = useState(null);

  const { data: teacherLookup } = useQuery({
    queryKey: ['staff-profile-classes', currentUser?.id, currentUser?.school_id],
    queryFn: () => loadTeacherProfileAndClasses(currentUser),
    enabled: !!currentUser?.id,
  });
  const myProfile = teacherLookup?.myStaff || null;
  const classes = teacherLookup?.classes || [];

  const assignedClass = myProfile ? classes.find(c => c.class_teacher_id === myProfile.id) : null;

  // Load ONLY the students in the assigned class (not all students).
  const { data: students = [] } = useQuery({
    queryKey: ['students', 'byClass', assignedClass?.id],
    queryFn: () => assignedClass?.id ? base44.entities.Student.filter({ class_id: assignedClass.id }, 'full_name', 200) : [],
    enabled: !!assignedClass?.id,
  });

  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list('name', 100) });

  const myStudents = students;
  // The class teacher is the current staff member — pass as staffList for StudentPreview.
  const staffList = myProfile ? [myProfile] : [];

  if (!assignedClass) {
    return (
      <div className="p-12 text-center">
        <AlertCircle className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
        <p className="font-medium">No Class Assigned</p>
        <p className="text-sm text-muted-foreground mt-1">You must be a class teacher to preview results.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Result Preview"
        subtitle={<>Class: <span className="font-medium text-primary">{formatClassName(assignedClass)}</span></>}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Session</Label>
          <SessionSelect value={session || activeSessionName} onValueChange={v => { setSession(v); setSelectedStudent(null); }} />
        </div>
        <div className="space-y-2">
          <Label>Term</Label>
          <Select value={term} onValueChange={v => { setTerm(v); setSelectedStudent(null); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="First Term">First Term</SelectItem>
              <SelectItem value="Second Term">Second Term</SelectItem>
              <SelectItem value="Third Term">Third Term</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {!selectedStudent ? (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {myStudents.length === 0 ? (
            <div className="p-12 text-center">
              <GraduationCap className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-muted-foreground">No students in your class</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {myStudents.map(s => (
                <div key={s.id} className="flex items-center justify-between px-5 py-3 hover:bg-muted/50 cursor-pointer transition-colors" onClick={() => setSelectedStudent(s)}>
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-bold">
                      {s.full_name?.[0]?.toUpperCase()}
                    </div>
                    <div>
                      <p className="font-medium text-foreground">{s.full_name}</p>
                      <p className="text-xs text-muted-foreground">{s.admission_number}</p>
                    </div>
                  </div>
                  <Button size="sm" variant="outline">Preview</Button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => setSelectedStudent(null)}>
              <ArrowLeft className="w-4 h-4 mr-1" />Back to list
            </Button>
            <p className="font-medium">{selectedStudent.full_name}</p>
          </div>
          <StudentPreview
            student={selectedStudent}
            session={effectiveSession}
            term={term}
            settings={settings}
            classes={classes}
            departments={departments}
            staffList={staffList}
          />
        </div>
      )}
    </div>
  );
}