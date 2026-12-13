import React, { useState, useRef, useMemo, useEffect } from 'react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { calcTotal, calcAttendance, getGrade, DEFAULT_GRADING_SCALE } from '@/lib/gradeEngine';
import { computeRankings } from '@/lib/rankingEngine';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import ResultTemplate from '@/components/result/ResultTemplate';
import SessionSelect from '@/components/shared/SessionSelect';
import { useSessions } from '@/hooks/useSessions';
import { Printer, CheckCircle2, Loader2,
  Users, GraduationCap, Mail, MessageSquare, Download
} from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';
import { useBranches } from '@/hooks/useBranches';
import BranchSelector from '@/components/branches/BranchSelector';
import { formatClassName, sortClasses } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';
import BulkResultEmailDialog from '@/components/results/BulkResultEmailDialog';
import EmailStatusBadge from '@/components/results/EmailStatusBadge';
import { escapeHtml, printHtmlInIframe } from '@/lib/htmlUtils';

/* ── Builds result data for a single student synchronously from pre-fetched data ── */
function buildStudentResult({ student, allScores, allAttendance, subjects, settings, classes, departments, staffList, classStudents }) {
  const scale = (settings?.grading_scale?.length > 0) ? settings.grading_scale : DEFAULT_GRADING_SCALE;

  const myScores = allScores.filter(s => s.student_id === student.id);
  // Use the historical class_id from the score records (not the student's
  // current class) so the header and ranking reflect the class the student
  // was in when the scores were recorded.
  const resultClassId = myScores[0]?.class_id || student.class_id;
  const myClass = classes.find(c => c.id === resultClassId);
  const myDept = departments.find(d => d.id === student.department_id);
  const staffMember = staffList.find(s => s.id === myClass?.class_teacher_id);

  const classScores = allScores.filter(s => s.class_id === resultClassId);
  const myAttendance = allAttendance.filter(a => a.student_id === student.id);
  const attendanceSummary = calcAttendance(myAttendance);

  // All three ranking scopes come from the same Score data via the engine.
  const rankings = computeRankings({
    student, classObj: myClass, classStudents: classStudents || [], allScores: classScores, subjects, settings,
  });

  const enrichedScores = rankings.eligibleScores.map(sc => {
    const total = sc.total ?? calcTotal(sc, settings);
    const { grade, remark } = getGrade(total, scale);
    return {
      ...sc, total,
      grade: sc.grade || grade,
      remark: sc.remark || remark,
      subjectName: subjects.find(s => s.id === sc.subject_id)?.name || 'Unknown',
    };
  });

  return {
    student, myClass, myDept, staffMember, enrichedScores, attendanceSummary,
    totalScore: rankings.totalScore, average: rankings.average,
    position: rankings.overallPosition?.rank || null,
    overallPosition: rankings.overallPosition,
    departmentPosition: rankings.departmentPosition,
    subjectPositions: rankings.subjectPositions,
    session: null, term: null,
  };
}

/* ── Hidden print area that renders all students ── */
function BulkPrintArea({ students, allScores, allAttendance, subjects, settings, classes, departments, staffList, allClassStudents, session, term, forwardRef }) {
  return (
    <div ref={forwardRef} style={{ position: 'fixed', left: '-99999px', top: 0, width: '210mm', visibility: 'hidden', pointerEvents: 'none' }}>
      {students.map((student) => {
        const section = student.section;
        const template = section === 'Primary' ? settings.primary_template : settings.secondary_template;
        const resultData = buildStudentResult({ student, allScores, allAttendance, subjects, settings, classes, departments, staffList, classStudents: allClassStudents });
        resultData.session = session;
        resultData.term = term;
        if (resultData.enrichedScores.length === 0) return null;
        return (
          <ResultTemplate key={student.id} data={resultData} settings={settings} template={template} />
        );
      })}
    </div>
  );
}

export default function BulkReportCards() {
  const { activeSessionName } = useSessions();
  const { hasBranches } = useBranches();
  const [filterBranchId, setFilterBranchId] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  const [session, setSession] = useState('');
  const [term, setTerm] = useState('First Term');
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [bulkEmailOpen, setBulkEmailOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const printRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const { settings } = useSchoolSettings();

  const effectiveSession = session || activeSessionName;

  // Lightweight reference data — small collections, safe to load upfront.
  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list() });

  // Filter classes by branch for multi-branch schools
  const branchFilteredClasses = sortClasses(hasBranches && filterBranchId
    ? classes.filter(c => c.branch_id === filterBranchId)
    : classes);
  const { data: subjects = [] } = useQuery({ queryKey: ['subjects'], queryFn: () => base44.entities.Subject.list() });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list() });
  const { data: staffList = [] } = useQuery({ queryKey: ['staff'], queryFn: () => base44.entities.StaffMember.list() });
  const { data: parents = [] } = useQuery({ queryKey: ['parents'], queryFn: () => base44.entities.Parent.list() });

  // Class-scoped queries — only fetch records for the selected class instead
  // of loading the entire school's data, so the page stays fast even for
  // schools with thousands of students.
  const { data: allStudents = [], isLoading: loadingStudents } = useQuery({
    queryKey: ['students', 'byClass', selectedClass],
    queryFn: () => base44.entities.Student.filter({ class_id: selectedClass }),
    enabled: !!selectedClass,
  });
  const { data: allScoresRaw = [] } = useQuery({
    queryKey: ['scores', 'byClass', selectedClass, effectiveSession, term],
    queryFn: () => base44.entities.Score.filter({ class_id: selectedClass, session: effectiveSession, term }),
    enabled: !!selectedClass && !!effectiveSession,
  });
  const { data: allAttendance = [] } = useQuery({
    queryKey: ['attendance', 'byClass', selectedClass],
    queryFn: () => base44.entities.Attendance.filter({ class_id: selectedClass }),
    enabled: !!selectedClass,
  });

  const classStudents = useMemo(() => allStudents.filter(s => s.class_id === selectedClass), [allStudents, selectedClass]);
  const allScores = useMemo(() => allScoresRaw.filter(s => s.session === effectiveSession && s.term === term), [allScoresRaw, effectiveSession, term]);
  const selectedClassName = formatClassName(classes.find(c => c.id === selectedClass));

  // Build summary stats for the selected class
  const classSummary = useMemo(() => {
    if (!selectedClass || classStudents.length === 0) return null;
    const scale = (settings?.grading_scale?.length > 0) ? settings.grading_scale : DEFAULT_GRADING_SCALE;
    const results = classStudents.map(student => {
      const myScores = allScores.filter(s => s.student_id === student.id);
      const totals = myScores.map(sc => sc.total ?? calcTotal(sc, settings));
      const avg = totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : 0;
      const { grade } = getGrade(avg, scale);
      const att = calcAttendance(allAttendance.filter(a => a.student_id === student.id));
      return { id: student.id, name: student.full_name, avg, grade, attendance: att.percentage, subjects: myScores.length };
    }).filter(r => r.subjects > 0);
    if (!results.length) return null;
    const classAvg = Math.round(results.reduce((s, r) => s + r.avg, 0) / results.length);
    const highest = [...results].sort((a, b) => b.avg - a.avg)[0];
    const lowest = [...results].sort((a, b) => a.avg - b.avg)[0];
    const passed = results.filter(r => r.avg >= 50).length;
    return { results, classAvg, highest, lowest, passed, total: results.length };
  }, [classStudents, allScores, allAttendance, settings, selectedClass]);

  const studentsWithScores = useMemo(() =>
    classStudents.filter(s => allScores.some(sc => sc.student_id === s.id)),
    [classStudents, allScores]);

  // Auto-select all students with scores whenever the list changes
  useEffect(() => {
    setSelectedIds(new Set(studentsWithScores.map(s => s.id)));
  }, [studentsWithScores]);

  const toggleStudent = (id) => setSelectedIds(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const selectAllStudents = () => setSelectedIds(new Set(studentsWithScores.map(s => s.id)));
  const clearSelection = () => setSelectedIds(new Set());

  const selectedStudents = useMemo(() =>
    studentsWithScores.filter(s => selectedIds.has(s.id)),
    [studentsWithScores, selectedIds]);

  const handlePrintAll = () => {
    if (!printRef.current || selectedStudents.length === 0) {
      toast.error('Please select at least one student.');
      return;
    }
    setGenerating(true);

    try {
      // Collect all stylesheets
      const styles = Array.from(document.styleSheets)
        .map(sheet => {
          try {
            return Array.from(sheet.cssRules).map(r => r.cssText).join('\n');
          } catch {
            return sheet.href ? `@import url("${sheet.href}");` : '';
          }
        }).join('\n');

      const content = printRef.current.innerHTML;
      const safeTitle = escapeHtml(`Bulk Results — ${selectedClassName}`);

      printHtmlInIframe(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>${safeTitle}</title>
  <style>
    ${styles}
    @page { size: A4 portrait; margin: 8mm; }
    *, *::before, *::after {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body { margin: 0; padding: 0; background: white; }
    @media screen, print {
      body * { visibility: visible !important; }
      .result-template {
        position: relative !important;
        inset: auto !important;
        width: 100% !important;
        max-width: 100% !important;
        min-height: auto !important;
        box-sizing: border-box !important;
        page-break-after: always;
        visibility: visible !important;
      }
      .result-template:last-child { page-break-after: auto; }
      .result-template * { visibility: visible !important; }
    }
  </style>
</head>
<body>${content}</body>
</html>`);
    } catch {
      toast.error('Could not prepare print layout');
    } finally {
      setTimeout(() => setGenerating(false), 600);
    }
  };

  // Generate a single multi-page PDF file (one report card per page) and download it.
  const handleDownloadPdf = async () => {
    if (!printRef.current || selectedStudents.length === 0) {
      toast.error('Please select at least one student.');
      return;
    }
    setGenerating(true);
    const area = printRef.current;
    const prevVis = area.style.visibility;
    area.style.visibility = 'visible';
    try {
      const cards = /** @type {HTMLElement[]} */ (Array.from(area.children));
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      for (let i = 0; i < cards.length; i++) {
        const canvas = await html2canvas(cards[i], { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
        const imgData = canvas.toDataURL('image/jpeg', 0.92);
        if (i > 0) pdf.addPage();
        let drawW = pageW;
        let drawH = (canvas.height / canvas.width) * drawW;
        if (drawH > pageH) { drawH = pageH; drawW = (canvas.width / canvas.height) * drawH; }
        pdf.addImage(imgData, 'JPEG', (pageW - drawW) / 2, 0, drawW, drawH);
      }
      pdf.save(`${`Results_${selectedClassName}_${effectiveSession}_${term}`.replace(/\s+/g, '_')}.pdf`);
      toast.success('PDF downloaded');
    } catch (e) {
      console.error(e);
      toast.error('Could not generate PDF');
    } finally {
      area.style.visibility = prevVis;
      setGenerating(false);
    }
  };

  const handleSendMessage = async () => {
    if (!classSummary) return;
    setSending(true);
    setSent(false);
    try {
      const { results, classAvg, highest, lowest, passed, total } = classSummary;
      const rankList = results
        .sort((a, b) => b.avg - a.avg)
        .slice(0, 10)
        .map((r, i) => `${i + 1}. ${r.name} — ${r.avg}% (${r.grade}) | Attendance: ${r.attendance}%`)
        .join('\n');

      const body = `📋 CLASS PERFORMANCE SUMMARY\n` +
        `Class: ${selectedClassName} | Session: ${effectiveSession} | ${term}\n\n` +
        `📊 KEY STATISTICS\n` +
        `• Class Average: ${classAvg}%\n` +
        `• Students Recorded: ${total}\n` +
        `• Students Passed (≥50%): ${passed} / ${total}\n` +
        `• Top Performer: ${highest.name} — ${highest.avg}%\n` +
        `• Needs Support: ${lowest.name} — ${lowest.avg}%\n\n` +
        `🏆 TOP 10 STUDENTS (by average)\n${rankList}\n\n` +
        `📄 Full result cards are available in the Print Results section.`;

      await base44.entities.Message.create({
        title: `Result Summary — ${selectedClassName} | ${effectiveSession} ${term}`,
        body,
        target: 'staff',
        sent_by: 'Admin',
      });

      setSent(true);
      toast.success('Summary sent to staff via internal messaging!');
    } catch (e) {
      toast.error('Failed to send message. Please try again.');
    } finally {
      setSending(false);
    }
  };

  // Individual + bulk result email sending is now handled by
  // ResultEmailDialog and BulkResultEmailDialog components.

  return (
    <div className="space-y-6">
      <PageHeader title="Bulk Report Cards" subtitle="Generate and distribute result cards for an entire class at once"
        actions={<EmailStatusBadge />}
      />

      {/* Filters */}
      <div className="bg-card rounded-xl border border-border p-5">
        <h2 className="font-semibold text-sm mb-4 text-foreground">Select Class & Period</h2>
        {hasBranches && (
          <div className="max-w-xs mb-4">
            <BranchSelector
              value={filterBranchId}
              onChange={(v) => {
                setFilterBranchId(v);
                setSelectedClass('');
                setSent(false);
              }}
            />
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label>Class</Label>
            <Select value={selectedClass} onValueChange={v => { setSelectedClass(v); setSent(false); }} disabled={hasBranches && !filterBranchId}>
              <SelectTrigger><SelectValue placeholder={hasBranches && !filterBranchId ? '— Select a branch first —' : 'Select class'} /></SelectTrigger>
              <SelectContent>
                {branchFilteredClasses.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Session</Label>
            <SessionSelect value={session || activeSessionName} onValueChange={v => { setSession(v); setSent(false); }} />
          </div>
          <div className="space-y-2">
            <Label>Term</Label>
            <Select value={term} onValueChange={v => { setTerm(v); setSent(false); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {['First Term', 'Second Term', 'Third Term'].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {!selectedClass && (
        <div className="p-12 text-center bg-card rounded-xl border border-border text-muted-foreground">
          <GraduationCap className="w-10 h-10 mx-auto mb-3 opacity-40" />
          <p>Select a class to get started</p>
        </div>
      )}

      {selectedClass && loadingStudents && (
        <div className="p-12 text-center bg-card rounded-xl border border-border text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
          Loading students...
        </div>
      )}

      {selectedClass && !loadingStudents && classStudents.length === 0 && (
        <div className="p-12 text-center bg-card rounded-xl border border-border text-muted-foreground">
          No students found in this class.
        </div>
      )}

      {selectedClass && classStudents.length > 0 && (
        <>
          {/* Class Summary Card */}
          {classSummary ? (
            <div className="bg-card rounded-xl border border-border p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-foreground">
                  {selectedClassName} — Academic Progress Summary
                  <Badge className="ml-2 bg-primary/10 text-primary border-0 text-xs">{effectiveSession} · {term}</Badge>
                </h2>
              </div>

              {/* Stats row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <SummaryStatCard label="Class Average" value={`${classSummary.classAvg}%`} />
                <SummaryStatCard label="Students Recorded" value={`${classSummary.total}`} />
                <SummaryStatCard label="Passed (≥50%)" value={`${classSummary.passed} / ${classSummary.total}`} />
                <SummaryStatCard
                  label="Fail Rate"
                  value={`${classSummary.total - classSummary.passed} / ${classSummary.total}`}
                />
              </div>

              {/* Top / Bottom */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center gap-3 p-3 bg-emerald-50 border border-emerald-100 rounded-lg">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                  <div>
                    <p className="text-xs text-muted-foreground">Top Performer</p>
                    <p className="font-semibold text-sm">{classSummary.highest.name}</p>
                    <p className="text-xs text-emerald-700">{classSummary.highest.avg}% — Grade {classSummary.highest.grade}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 bg-red-50 border border-red-100 rounded-lg">
                  <Users className="w-5 h-5 text-red-500 flex-shrink-0" />
                  <div>
                    <p className="text-xs text-muted-foreground">Needs Most Support</p>
                    <p className="font-semibold text-sm">{classSummary.lowest.name}</p>
                    <p className="text-xs text-red-600">{classSummary.lowest.avg}% — Grade {classSummary.lowest.grade}</p>
                  </div>
                </div>
              </div>

              {/* Student list */}
              <div className="flex items-center gap-2 mb-3">
                <Checkbox
                  checked={selectedStudents.length === studentsWithScores.length && studentsWithScores.length > 0}
                  onCheckedChange={(checked) => checked ? selectAllStudents() : clearSelection()}
                />
                <span className="text-xs text-muted-foreground">
                  {selectedStudents.length} of {studentsWithScores.length} students selected
                </span>
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={selectAllStudents}>Select All</Button>
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={clearSelection} disabled={selectedIds.size === 0}>Clear</Button>
              </div>
              {/* Mobile student selection list */}
              <div className="md:hidden space-y-2">
                {[...classSummary.results]
                  .sort((a, b) => b.avg - a.avg)
                  .map((r, i) => (
                    <label
                      key={r.id || i}
                      className={`flex items-center gap-3 rounded-2xl border p-3.5 cursor-pointer transition-colors ${
                        selectedIds.has(r.id) ? 'border-primary/40 bg-primary/5' : 'border-border bg-card'
                      }`}
                    >
                      <Checkbox
                        checked={selectedIds.has(r.id)}
                        onCheckedChange={() => toggleStudent(r.id)}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{r.name}</p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          #{i + 1} · Att {r.attendance}% · {r.avg >= 50 ? 'Pass' : 'Fail'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold text-foreground tabular-nums">{r.avg}%</p>
                        <p className={`text-xs font-semibold ${r.grade === 'A' ? 'text-emerald-600' : r.grade === 'F' ? 'text-red-500' : 'text-muted-foreground'}`}>
                          Grade {r.grade}
                        </p>
                      </div>
                    </label>
                  ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/30">
                      <th className="w-10 text-left px-3 py-2 text-muted-foreground font-medium"></th>
                      <th className="text-left px-3 py-2 text-muted-foreground font-medium">Rank</th>
                      <th className="text-left px-3 py-2 text-muted-foreground font-medium">Student</th>
                      <th className="text-center px-3 py-2 text-muted-foreground font-medium">Average</th>
                      <th className="text-center px-3 py-2 text-muted-foreground font-medium">Grade</th>
                      <th className="text-center px-3 py-2 text-muted-foreground font-medium">Attendance</th>
                      <th className="text-center px-3 py-2 text-muted-foreground font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...classSummary.results]
                      .sort((a, b) => b.avg - a.avg)
                      .map((r, i) => (
                        <tr key={r.id || i} className={`border-b border-border transition-colors ${selectedIds.has(r.id) ? 'bg-primary/5' : 'hover:bg-muted/30'}`}>
                          <td className="px-3 py-2">
                            <Checkbox
                              checked={selectedIds.has(r.id)}
                              onCheckedChange={() => toggleStudent(r.id)}
                            />
                          </td>
                          <td className="px-3 py-2 text-muted-foreground font-mono">#{i + 1}</td>
                          <td className="px-3 py-2 font-medium">{r.name}</td>
                          <td className="px-3 py-2 text-center font-bold tabular-nums">{r.avg}%</td>
                          <td className="px-3 py-2 text-center">
                            <Badge className={`text-xs ${r.grade === 'A' ? 'bg-emerald-600' : r.grade === 'B' ? 'bg-blue-600' : r.grade === 'C' ? 'bg-amber-500' : 'bg-red-500'} text-white border-0`}>
                              {r.grade}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-center text-muted-foreground tabular-nums">{r.attendance}%</td>
                          <td className="px-3 py-2 text-center">
                            {r.avg >= 50
                              ? <Badge className="bg-emerald-100 text-emerald-700 border-0 text-xs">Pass</Badge>
                              : <Badge className="bg-red-100 text-red-700 border-0 text-xs">Fail</Badge>}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center bg-card rounded-xl border border-border text-muted-foreground">
              No scores recorded for <strong>{selectedClassName}</strong> in {effectiveSession} — {term}.
            </div>
          )}

          {/* Action Buttons */}
          {classSummary && (
            <div className="bg-card rounded-xl border border-border p-5">
              <h2 className="font-semibold text-sm text-foreground mb-4">Generate & Distribute</h2>
              <div className="flex flex-col sm:flex-row gap-3">

                {/* Print All PDF */}
                <Button
                  onClick={handlePrintAll}
                  disabled={generating || selectedStudents.length === 0}
                  className="flex-1 bg-primary hover:bg-primary/90"
                >
                  {generating
                    ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</>
                    : <><Printer className="w-4 h-4 mr-2" />Print / Save PDF ({selectedStudents.length} selected)</>}
                </Button>

                {/* Download combined PDF */}
                <Button
                  onClick={handleDownloadPdf}
                  disabled={generating || selectedStudents.length === 0}
                  variant="outline"
                  className="flex-1"
                >
                  {generating
                    ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</>
                    : <><Download className="w-4 h-4 mr-2" />Download PDF ({selectedStudents.length})</>}
                </Button>

                {/* Send to Staff via Messages */}
                <Button
                  onClick={handleSendMessage}
                  disabled={sending || sent}
                  variant="outline"
                  className="flex-1"
                >
                  {sent
                    ? <><CheckCircle2 className="w-4 h-4 mr-2 text-emerald-600" />Summary Sent!</>
                    : sending
                    ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Sending...</>
                    : <><MessageSquare className="w-4 h-4 mr-2" />Send Summary to Staff</>}
                </Button>

                {/* Bulk email results to parents/students */}
                <Button
                  onClick={() => setBulkEmailOpen(true)}
                  disabled={selectedStudents.length === 0}
                  variant="outline"
                  className="flex-1"
                >
                  <Mail className="w-4 h-4 mr-2" />Bulk Send Email ({selectedStudents.length})
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-3">
                • <strong>Print / Save PDF</strong> generates one combined PDF document with all selected students' report cards. Use the checkboxes to choose which students to include. &nbsp;
                • <strong>Send Summary to Staff</strong> posts a class performance summary to the internal messaging system. &nbsp;
                • <strong>Bulk Send Email</strong> sends result summaries to parents and/or students via email.
              </p>
            </div>
          )}
        </>
      )}

      {/* Hidden print area */}
      {selectedClass && studentsWithScores.length > 0 && settings && (
        <BulkPrintArea
          students={selectedStudents}
          allScores={allScores}
          allAttendance={allAttendance}
          subjects={subjects}
          settings={settings}
          classes={classes}
          departments={departments}
          staffList={staffList}
          allClassStudents={classStudents}
          session={effectiveSession}
          term={term}
          forwardRef={printRef}
        />
      )}

      <BulkResultEmailDialog
        open={bulkEmailOpen}
        onOpenChange={setBulkEmailOpen}
        students={selectedStudents}
        allScores={allScores}
        subjects={subjects}
        classes={classes}
        departments={departments}
        parents={parents}
        settings={settings}
        session={effectiveSession}
        term={term}
      />
    </div>
  );
}

function SummaryStatCard({ label, value }) {
  return (
    <div className="bg-card border border-border rounded-2xl p-3.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-bold text-foreground tabular-nums mt-0.5">{value}</p>
    </div>
  );
}