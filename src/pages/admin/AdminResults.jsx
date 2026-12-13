import React, { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { useResultData } from '@/hooks/useResultData';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ResultTemplate from '@/components/result/ResultTemplate';
import { Search, GraduationCap, Send, Loader2, Download } from 'lucide-react';
import SessionSelect from '@/components/shared/SessionSelect';
import { useSessions } from '@/hooks/useSessions';
import { downloadResultPdf } from '@/lib/downloadPdf';
import { sendFullResultSummary } from '@/lib/notifications';
import PageHeader from '@/components/shared/PageHeader';
import { calcTotal, getGrade, DEFAULT_GRADING_SCALE } from '@/lib/gradeEngine';
import { toast } from 'sonner';
import { formatClassName, sortClasses } from '@/lib/classUtils';
import { useBranches } from '@/hooks/useBranches';
import ResultEmailDialog from '@/components/results/ResultEmailDialog';
import EmailStatusBadge from '@/components/results/EmailStatusBadge';
import { apiFetch } from '@/lib/apiClient';
import { AppListCard } from '@/components/mobile';

function StudentResultViewer({ student, session, term, settings, classes, departments, staffList, parents }) {
  const printRef = useRef();
  const [downloading, setDownloading] = React.useState(false);
  const [emailOpen, setEmailOpen] = React.useState(false);

  const { enrichedScores, totalScore, average, attendanceSummary, position, overallPosition, departmentPosition, subjectPositions, resultClassId } = useResultData({
    student,
    studentId: student?.id,
    classId: student?.class_id,
    session,
    term,
    settings,
  });

  // Use the class the student was in when scores were recorded (historical),
  // so a promoted student's old report sheet shows the former class.
  const myClass = classes.find(c => c.id === (resultClassId || student?.class_id));
  const myDept = departments.find(d => d.id === student?.department_id);
  const staffMember = staffList.find(s => s.id === myClass?.class_teacher_id);

  const handleDownloadPdf = async () => {
    if (!printRef.current) return;
    setDownloading(true);
    const filename = `${student?.full_name?.replace(/\s+/g, '_')}_${term.replace(/\s+/g, '_')}_${session}_Report.pdf`;
    await downloadResultPdf(printRef.current, filename);
    setDownloading(false);
  };

  const section = myClass?.section || student?.section;
  const template = section === 'Primary' ? (settings?.primary_template || 'classic') : (settings?.secondary_template || 'modern');
  const resultData = { student, myClass, myDept, staffMember, enrichedScores, attendanceSummary, totalScore, average, position, overallPosition, departmentPosition, subjectPositions, session, term };



  if (enrichedScores.length === 0) {
    return (
      <div className="p-8 text-center text-muted-foreground bg-card rounded-2xl border border-border">
        No scores recorded for this student in {session} — {term}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Quick summary bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-card border border-border rounded-lg p-3 text-center">
          <p className="text-lg font-bold text-primary">{average}%</p>
          <p className="text-xs text-muted-foreground">Average</p>
        </div>
        <div className="bg-card border border-border rounded-lg p-3 text-center">
          <p className="text-lg font-bold text-foreground">{enrichedScores.length}</p>
          <p className="text-xs text-muted-foreground">Subjects</p>
        </div>
        <div className="bg-card border border-border rounded-lg p-3 text-center">
          <p className={`text-lg font-bold ${attendanceSummary.percentage >= 75 ? 'text-emerald-600' : 'text-red-500'}`}>{attendanceSummary.percentage}%</p>
          <p className="text-xs text-muted-foreground">Attendance Rate</p>
        </div>
        <div className="bg-card border border-border rounded-lg p-3 text-center">
          <p className="text-lg font-bold text-foreground">{attendanceSummary.present} <span className="text-sm font-normal text-muted-foreground">/ {attendanceSummary.present + attendanceSummary.absent}</span></p>
          <p className="text-xs text-muted-foreground">Days Present</p>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => setEmailOpen(true)}>
          <Send className="w-4 h-4 mr-1" /> Send Email
        </Button>
        <Button variant="outline" size="sm" onClick={handleDownloadPdf} disabled={downloading}>
          {downloading ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Download className="w-4 h-4 mr-1" />}
          {downloading ? 'Generating...' : 'Download PDF'}
        </Button>
      </div>
      <div className="bg-card rounded-2xl border border-border overflow-x-auto shadow-sm">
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

export default function AdminResults() {
  const { activeSessionName } = useSessions();
  const [session, setSession] = useState('');
  const [term, setTerm] = useState('First Term');
  const effectiveSession = session || activeSessionName;
  const [filterClass, setFilterClass] = useState('');
  const [filterBranch, setFilterBranch] = useState('');
  const [search, setSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [publishing, setPublishing] = useState(false);

  const { settings } = useSchoolSettings();
  const { hasBranches, activeBranches } = useBranches();
  const { data: students = [] } = useQuery({
    queryKey: ['students', 'byClass', filterClass],
    queryFn: () => filterClass
      ? base44.entities.Student.filter({ class_id: filterClass })
      : base44.entities.Student.list('-created_date', 1500),
    staleTime: 0,
  });
  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list('name', 200), staleTime: 0 });

  const branchFilteredClasses = sortClasses(hasBranches && filterBranch
    ? classes.filter(c => c.branch_id === filterBranch)
    : classes);
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list() });
  const { data: staffList = [] } = useQuery({ queryKey: ['staff'], queryFn: () => base44.entities.StaffMember.list() });
  const { data: parents = [] } = useQuery({ queryKey: ['parents'], queryFn: () => base44.entities.Parent.list() });
  const { data: subjects = [] } = useQuery({ queryKey: ['subjects'], queryFn: () => base44.entities.Subject.list() });

  const scale = (settings?.grading_scale?.length > 0) ? settings.grading_scale : DEFAULT_GRADING_SCALE;

  const handlePublishResults = async () => {
    const targetStudents = filterClass ? students.filter(s => s.class_id === filterClass) : students;
    if (targetStudents.length === 0) { toast.error('No students found for selected filter'); return; }
    setPublishing(true);
    try {
      // Fetch only the scores and parents needed for this publish run —
      // scoped to the selected class/term so we never load the entire
      // school's score history on page load.
      const [publishScores, publishParents] = await Promise.all([
        base44.entities.Score.filter(filterClass
          ? { class_id: filterClass, session: effectiveSession, term }
          : { session: effectiveSession, term }),
        base44.entities.Parent.list(),
      ]);
      let notified = 0;
      const promises = targetStudents.map(async (student) => {
        const studentScores = publishScores.filter(sc => sc.student_id === student.id);
        if (studentScores.length === 0) return;
        const scores = studentScores.map(sc => {
          const total = sc.total ?? calcTotal(sc, settings);
          const { grade } = getGrade(total, scale);
          return { subjectName: subjects.find(s => s.id === sc.subject_id)?.name || 'Unknown', total, grade };
        });
        await sendFullResultSummary({ student, parents: publishParents, scores, session: effectiveSession, term, schoolName: settings?.school_name });
        notified++;
      });
      await apiFetch('/api/admin/results/publish', {
        method: 'POST',
        body: JSON.stringify({
          result_visibility: true,
          session: effectiveSession,
          term,
          ...(filterClass ? { class_id: filterClass } : {}),
        }),
      });
      await Promise.allSettled(promises);
      toast.success(`Results published and summaries processed for ${notified} student(s)`);
    } catch (e) {
      toast.error(e?.message || 'Could not publish results. Please try again.');
    } finally {
      setPublishing(false);
    }
  };

  const filtered = students.filter(s => {
    const matchBranch = !hasBranches || !filterBranch || s.branch_id === filterBranch;
    const matchClass = !filterClass || s.class_id === filterClass;
    const matchSearch = !search || s.full_name?.toLowerCase().includes(search.toLowerCase()) || s.admission_number?.toLowerCase().includes(search.toLowerCase());
    return matchBranch && matchClass && matchSearch;
  });

  const getClassName = (id) => { const c = classes.find(c => c.id === id); return c ? formatClassName(c) : '—'; };

  return (
    <div className="space-y-6">
      <PageHeader title="Generate Results" subtitle="Search a student and preview / print their result"
        actions={
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 w-full sm:w-auto">
            <EmailStatusBadge />
            <Button onClick={handlePublishResults} disabled={publishing} className="w-full sm:w-auto shrink-0">
              {publishing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
              {publishing ? 'Sending...' : 'Publish Results & Notify Parents'}
            </Button>
          </div>
        }
      />

      {hasBranches && (
        <div className="max-w-xs space-y-2">
          <Label>Filter by Branch</Label>
          <Select value={filterBranch || 'all'} onValueChange={v => { setFilterBranch(v === 'all' ? '' : v); setFilterClass(''); setSelectedStudent(null); }}>
            <SelectTrigger><SelectValue placeholder="All Branches" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Branches</SelectItem>
              {activeBranches.map(b => <SelectItem key={b.id} value={b.id}>{b.branch_name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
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
        <div className="space-y-2">
          <Label>Filter by Class</Label>
          <Select value={filterClass || 'all'} onValueChange={v => { setFilterClass(v === 'all' ? '' : v); setSelectedStudent(null); }}>
            <SelectTrigger><SelectValue placeholder="All Classes" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Classes</SelectItem>
              {branchFilteredClasses.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Search Student</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Name or admission no." value={search} onChange={e => { setSearch(e.target.value); setSelectedStudent(null); }} />
          </div>
        </div>
      </div>

      {!selectedStudent ? (
        <div className="space-y-2">
          {filtered.length === 0 ? (
            <div className="bg-card rounded-2xl border border-border p-12 text-center">
              <GraduationCap className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-muted-foreground">No students found</p>
            </div>
          ) : (
            <>
              {filtered.slice(0, 20).map(s => (
                <AppListCard
                  key={s.id}
                  title={s.full_name}
                  subtitle={[s.admission_number, getClassName(s.class_id)].filter(Boolean).join(' · ')}
                  rightValue="View Result"
                  showChevron
                  onClick={() => setSelectedStudent(s)}
                />
              ))}
              {filtered.length > 20 && <p className="text-center text-xs text-muted-foreground py-3">Showing first 20 — refine your search</p>}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => setSelectedStudent(null)}>← Back to list</Button>
            <p className="font-medium">{selectedStudent.full_name} · {getClassName(selectedStudent.class_id)}</p>
          </div>
          <StudentResultViewer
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