import React, { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { useResultData } from '@/hooks/useResultData';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import ResultTemplate from '@/components/result/ResultTemplate';
import { Printer, GraduationCap, ArrowLeft, Loader2, Send } from 'lucide-react';
import { formatClassName, sortClasses } from '@/lib/classUtils';
import { useBranches } from '@/hooks/useBranches';
import BranchSelector from '@/components/branches/BranchSelector';
import SessionSelect from '@/components/shared/SessionSelect';
import { useSessions } from '@/hooks/useSessions';
import { downloadResultPdf } from '@/lib/downloadPdf';
import PageHeader from '@/components/shared/PageHeader';
import ResultEmailDialog from '@/components/results/ResultEmailDialog';
import EmailStatusBadge from '@/components/results/EmailStatusBadge';

function SingleResultViewer({ student, session, term, settings, classes, departments, staffList, parents }) {
  const printRef = useRef();
  const [emailOpen, setEmailOpen] = React.useState(false);

  const { enrichedScores, totalScore, average, attendanceSummary, position, overallPosition, departmentPosition, subjectPositions, resultClassId } = useResultData({
    student,
    studentId: student?.id,
    classId: student?.class_id,
    session, term, settings,
  });

  // Use the class the student was in when scores were recorded (historical),
  // so a promoted student's old report sheet shows the former class.
  const myClass = classes.find(c => c.id === (resultClassId || student?.class_id));
  const myDept = departments.find(d => d.id === student?.department_id);
  const staffMember = staffList.find(s => s.id === myClass?.class_teacher_id);
  const section = myClass?.section || student?.section;
  const template = section === 'Primary' ? settings.primary_template : settings.secondary_template;

  const resultData = { student, myClass, myDept, staffMember, enrichedScores, attendanceSummary, totalScore, average, position, overallPosition, departmentPosition, subjectPositions, session, term };

  const doPrint = () => {
    downloadResultPdf(printRef.current, `result-${student?.full_name || 'student'}.pdf`);
  };

  if (enrichedScores.length === 0) {
    return <div className="p-8 text-center text-muted-foreground bg-card rounded-xl border border-border">No scores recorded for {student?.full_name} in {session} — {term}</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => setEmailOpen(true)}>
          <Send className="w-4 h-4 mr-1" /> Send Email
        </Button>
        <Button variant="outline" size="sm" onClick={doPrint}>
          <Printer className="w-4 h-4 mr-1" /> Print / Save PDF
        </Button>
      </div>
      <div className="bg-card rounded-xl border border-border overflow-hidden shadow">
        <div ref={printRef}>
          <ResultTemplate data={resultData} settings={settings} template={template} />
        </div>
      </div>

      <ResultEmailDialog
        open={emailOpen}
        onOpenChange={setEmailOpen}
        student={student}
        classObj={myClass}
        department={myDept}
        session={session}
        term={term}
        scores={enrichedScores.map(s => ({ subjectName: s.subjectName, total: s.total, grade: s.grade }))}
        average={average}
        position={overallPosition || position}
        settings={settings}
        parents={parents}
      />
    </div>
  );
}

export default function AdminPrintResults() {
  const { activeSessionName } = useSessions();
  const [selectedClass, setSelectedClass] = useState('');
  const [filterBranch, setFilterBranch] = useState('');
  const [session, setSession] = useState('');
  const [term, setTerm] = useState('First Term');
  const effectiveSession = session || activeSessionName;
  const [selectedStudent, setSelectedStudent] = useState(null);
  const { settings } = useSchoolSettings();
  const { hasBranches } = useBranches();

  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list() });

  const branchFilteredClasses = sortClasses(hasBranches && filterBranch
    ? classes.filter(c => c.branch_id === filterBranch)
    : classes);
  const { data: students = [], isLoading: loadingStudents } = useQuery({
    queryKey: ['students', 'byClass', selectedClass],
    queryFn: () => base44.entities.Student.filter({ class_id: selectedClass }),
    enabled: !!selectedClass,
  });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list() });
  const { data: staffList = [] } = useQuery({ queryKey: ['staff'], queryFn: () => base44.entities.StaffMember.list() });
  const { data: parents = [] } = useQuery({ queryKey: ['parents'], queryFn: () => base44.entities.Parent.list() });

  const classStudents = students.filter(s => s.class_id === selectedClass);
  const getClassName = (id) => { const c = classes.find(c => c.id === id); return c ? formatClassName(c) : '—'; };

  return (
    <div className="space-y-6">
      <PageHeader title="Print Results" subtitle="Select a class and student to preview and print their result"
        actions={<EmailStatusBadge />}
      />

      {hasBranches && (
        <div className="max-w-xs">
          <BranchSelector
            value={filterBranch}
            onChange={(v) => { setFilterBranch(v); setSelectedClass(''); setSelectedStudent(null); }}
          />
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label>Class</Label>
          <Select value={selectedClass} onValueChange={v => { setSelectedClass(v); setSelectedStudent(null); }} disabled={hasBranches && !filterBranch}>
            <SelectTrigger><SelectValue placeholder={hasBranches && !filterBranch ? '— Select a branch first —' : 'Select class'} /></SelectTrigger>
            <SelectContent>
              {branchFilteredClasses.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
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

      {!selectedClass && (
        <div className="p-12 text-center bg-card rounded-xl border border-border text-muted-foreground">
          Select a class to view students.
        </div>
      )}

      {selectedClass && loadingStudents && (
        <div className="p-12 text-center bg-card rounded-xl border border-border text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
          Loading students...
        </div>
      )}

      {selectedClass && !loadingStudents && !selectedStudent && (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {classStudents.length === 0 ? (
            <div className="p-12 text-center">
              <GraduationCap className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-muted-foreground">No students in this class</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              <div className="px-5 py-3 bg-muted/30 text-sm font-medium text-muted-foreground">
                {classStudents.length} students in {getClassName(selectedClass)}
              </div>
              {classStudents.map(s => (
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
                  <Button size="sm" variant="outline"><Printer className="w-3 h-3 mr-1" />View Result</Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {selectedStudent && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => setSelectedStudent(null)}>
              <ArrowLeft className="w-4 h-4 mr-1" />Back to list
            </Button>
            <p className="font-medium">{selectedStudent.full_name} · {getClassName(selectedStudent.class_id)}</p>
          </div>
          <SingleResultViewer
            student={selectedStudent}
            session={effectiveSession}
            term={term}
            settings={settings}
            classes={classes}
            departments={departments}
            staffList={staffList}
            parents={parents}
          />
        </div>
      )}
    </div>
  );
}