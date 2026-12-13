import React, { useRef, useState, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Upload, Download, Loader2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useSubscriptionLimits } from '@/hooks/useSubscriptionLimits';
import { useBranches } from '@/hooks/useBranches';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { parseCsvText, downloadParentTemplate, logImportExport } from '@/lib/csvUtils';
import { formatClassName } from '@/lib/classUtils';
import { findStudentByAdmissionNumber } from '@/lib/admissionNumber';
import ImportReport from '@/components/csv/ImportReport';
import SubscriptionLimitGate from '@/components/csv/SubscriptionLimitGate';
import { enqueueImport, pollImportJobs, aggregateJobResults } from '@/lib/importJobQueue';

const REQUIRED_COLS = ['full_name', 'username', 'student_admission_numbers'];

export default function ParentCsvImport({ students: studentsProp = undefined, onDone }) {
  const { canCreate, limits, adminUser, usage } = useSubscriptionLimits();
  const { hasBranches, activeBranches, isLoading } = useBranches();
  const { currentUser } = useSchoolAuth();

  // Fetch students on demand when the dialog opens — avoids loading the
  // full student list on the Manage Parents page.  Falls back to a prop
  // if one is passed with data (backward compatibility).
  const [students, setStudents] = useState(studentsProp && studentsProp.length ? studentsProp : []);
  const [classes, setClasses] = useState([]);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [limitError, setLimitError] = useState(null);
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  useEffect(() => {
    if (studentsProp && studentsProp.length) { setStudents(studentsProp); return; }
    if (!open) return;
    base44.entities.Student.filter({}, 'full_name', 2000).then(setStudents).catch(() => {});
    base44.entities.Class.list('name', 500).then(setClasses).catch(() => {});
  }, [open, studentsProp]);

  const schoolIdentifier = adminUser?.school_identifier || '';

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setLimitError(null);
    setResult(null);

    const reader = new FileReader();
    reader.onload = (ev) => {
      const { headers, rows } = parseCsvText(ev.target.result);
      const missing = REQUIRED_COLS.filter((c) => !headers.includes(c));
      if (missing.length) {
        toast.error(`CSV missing columns: ${missing.join(', ')}`);
        return;
      }

      const seenUsernames = new Map();

      const validated = rows.map((row, i) => {
        const errs = [];
        const warnings = [];

        if (!row.full_name?.trim()) errs.push('full_name required');

        const username = row.username?.trim().toLowerCase();
        if (!username) {
          errs.push('username required');
        } else {
          if (seenUsernames.has(username)) {
            errs.push(`duplicate username (first seen at row ${seenUsernames.get(username)})`);
          } else {
            seenUsernames.set(username, i + 2);
          }
        }

        const admNumbers = (row.student_admission_numbers || '')
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean);
        const classNames = (row.student_classes || '')
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean);
        let matchedStudents = [];
        if (admNumbers.length === 0) {
          errs.push('student_admission_numbers required (at least one)');
        } else {
          const notFound = [];
          const classMismatches = [];
          admNumbers.forEach((adm, idx) => {
            const csvClass = classNames[idx];
            // Resolve class first so we can use it to disambiguate admission numbers
            let classId = null;
            if (csvClass) {
              const cls = classes.find(
                (c) =>
                  formatClassName(c).toLowerCase() === csvClass.toLowerCase() ||
                  c.name.toLowerCase() === csvClass.toLowerCase()
              );
              if (cls) classId = cls.id;
            }
            const student = findStudentByAdmissionNumber(adm, students, classId);
            if (!student) {
              notFound.push(adm);
              return;
            }
            // If a class is specified for this child, verify the student belongs to it.
            if (csvClass) {
              const cls = classes.find(
                (c) =>
                  formatClassName(c).toLowerCase() === csvClass.toLowerCase() ||
                  c.name.toLowerCase() === csvClass.toLowerCase()
              );
              if (cls && student.class_id !== cls.id) {
                classMismatches.push(`"${adm}" is in ${formatClassName(classes.find(c => c.id === student.class_id)) || 'a different class'}, not "${csvClass}"`);
              } else if (!cls) {
                errs.push(`class "${csvClass}" not found (row ${i + 2})`);
              }
            }
            matchedStudents.push(student);
          });
          if (notFound.length > 0) {
            errs.push(`admission number(s) not found: ${notFound.join(', ')}`);
          }
          if (classMismatches.length > 0) {
            errs.push(`class mismatch: ${classMismatches.join('; ')}`);
          }
        }

        // Branch: inherit from first matched student, or use optional branch column
        let branch = null;
        if (hasBranches) {
          const firstStudent = matchedStudents[0];
          if (firstStudent?.branch_id) {
            branch = activeBranches.find((b) => b.id === firstStudent.branch_id);
          }

          if (!branch && row.branch?.trim()) {
            const branchVal = row.branch.trim();
            branch = activeBranches.find(
              (b) =>
                b.branch_name.toLowerCase() === branchVal.toLowerCase() ||
                b.branch_identifier.toLowerCase() === branchVal.toLowerCase()
            );
            if (!branch) errs.push(`branch "${branchVal}" not found`);
          }

          if (!branch && matchedStudents.length === 0) {
            warnings.push('no branch could be determined — will use default');
          }
        }

        return {
          ...row,
          _matchedStudents: matchedStudents,
          _rowNum: i + 2,
          _errors: errs,
          _warnings: warnings,
          _branch: branch,
        };
      });

      setPreview(validated);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImport = async () => {
    if (!preview) return;
    const valid = preview.filter((r) => r._errors.length === 0);
    if (!valid.length) {
      toast.error('No valid rows to import');
      return;
    }

    const existingCount = usage?.parents || 0;

    const limitCheck = canCreate('parents', valid.length);
    if (!limitCheck.allowed) {
      setLimitError({ current: existingCount, max: limits.parents, csvCount: valid.length });
      await logImportExport({
        operationType: 'import',
        module: 'parents',
        recordsTotal: preview.length,
        result: 'rejected',
        errorSummary: limitCheck.message,
        user: currentUser,
        schoolIdentifier,
      });
      return;
    }

    // ── Background job queue ──────────────────────────────────────
    // Rows are enqueued as ImportJob records (chunked at 250 rows each)
    // and processed by the importProcessor worker with controlled
    // concurrency — so 100+ schools importing 1000+ rows at the same
    // time won't time out.
    setImporting(true);
    setProgress(10);
    try {
      const rows = valid.map((row) => {
        const admNumbers = (row.student_admission_numbers || '')
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean);
        const classNames = (row.student_classes || '')
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean);
        return {
          full_name: row.full_name.trim(),
          username: row.username.trim().toLowerCase(),
          phone: row.phone?.trim() || null,
          branch_identifier: hasBranches ? (row._branch?.branch_identifier || row.branch?.trim() || null) : null,
          student_admission_numbers: admNumbers,
          student_classes: classNames,
          gmail: row.gmail?.trim() || null,
          password: row.password?.trim() || null,
        };
      });

      let reportResult;
      try {
        const jobIds = await enqueueImport('parentData', currentUser.id, rows);
        setProgress(30);

        let allDone = false;
        let pollCount = 0;
        const MAX_POLLS = 40;
        while (!allDone && pollCount < MAX_POLLS) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          const pollResult = await pollImportJobs('parentData', currentUser.id, jobIds);
          allDone = pollResult.allDone;
          pollCount++;
          if (pollCount === 1 && !allDone) {
            const anyProgress = pollResult.jobs.some(j => j.status === 'running' || j.status === 'completed' || j.status === 'failed');
            if (!anyProgress) throw new Error('Backend import processor unavailable');
          }
          const completed = pollResult.jobs.filter(j => j.status === 'completed' || j.status === 'failed').length;
          setProgress(30 + Math.round((completed / jobIds.length) * 60));
        }
        if (!allDone) throw new Error('Import timed out — backend processor unavailable');
        const finalPoll = await pollImportJobs('parentData', currentUser.id, jobIds);
        reportResult = aggregateJobResults(finalPoll.jobs, valid.length);
      } catch (backendErr) {
        // Fallback: client-side import when the backend function is
        // unavailable (integration credits exhausted).  Processes rows
        // directly via the entity API — no backend function, no credits.
        setProgress(40);
        const { clientSideParentImport } = await import('@/lib/clientParentImport');
        reportResult = await clientSideParentImport(rows, currentUser.school_id, schoolIdentifier, hasBranches, activeBranches, students, classes);
        setProgress(90);
      }
      setResult(reportResult);

      await logImportExport({
        operationType: 'import',
        module: 'parents',
        recordsTotal: preview.length,
        recordsImported: reportResult.success,
        recordsSkipped: reportResult.failed,
        result: reportResult.failed === 0 ? 'success' : reportResult.success > 0 ? 'partial' : 'failed',
        errorSummary: reportResult.failed > 0 ? `${reportResult.failed} records skipped` : '',
        user: currentUser,
        schoolIdentifier,
      });

      if (reportResult.success > 0) onDone();
    } catch (err) {
      toast.error(err?.message || 'Import failed');
    } finally {
      setImporting(false);
      setProgress(0);
    }
  };

  const handleClose = () => {
    setOpen(false);
    setPreview(null);
    setResult(null);
    setLimitError(null);
    setProgress(0);
  };

  const errorCount = preview?.filter((r) => r._errors.length > 0).length ?? 0;
  const validCount = preview ? preview.length - errorCount : 0;
  const duplicateInFile = preview?.filter((r) => r._errors.some((e) => e.includes('duplicate'))).length ?? 0;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Upload className="w-4 h-4 mr-1" /> Import CSV
      </Button>

      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Bulk Import Parents (CSV)</DialogTitle>
          </DialogHeader>

          {!preview && !result && !limitError && (
            <div className="space-y-4">
              <div className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center space-y-3">
                <Upload className="w-8 h-8 text-muted-foreground mx-auto" />
                <p className="text-sm text-muted-foreground">Upload a CSV file with parent data</p>
                <Button onClick={() => fileRef.current.click()} disabled={isLoading}>
                  {isLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  Choose File
                </Button>
                <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleFile} />
              </div>

              <div className="rounded-lg border border-border bg-card p-4 space-y-2">
                <p className="text-sm font-medium">Required columns:</p>
                <div className="flex flex-wrap gap-1">
                  {REQUIRED_COLS.map((c) => (
                    <code key={c} className="text-xs bg-muted px-1.5 py-0.5 rounded">{c}</code>
                  ))}
                </div>
                <p className="text-sm font-medium mt-2">Optional columns:</p>
                <div className="flex flex-wrap gap-1">
                  {(hasBranches ? ['phone', 'branch', 'student_classes', 'gmail', 'password'] : ['phone', 'student_classes', 'gmail', 'password']).map((c) => (
                    <code key={c} className="text-xs bg-muted px-1.5 py-0.5 rounded">{c}</code>
                  ))}
                </div>
                {hasBranches && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-2">
                    <AlertTriangle className="w-3 h-3 inline mr-1" />
                    Multi-branch school — parents automatically inherit the branch from their linked student(s). The <strong>branch</strong> column is optional and used as a fallback when no student is linked.
                  </p>
                )}
                <p className="text-xs text-muted-foreground mt-2">
                  • <strong>username</strong>: the parent login name only (e.g. <code className="bg-muted px-1 rounded">obanigba</code>) — the school domain (e.g. <code className="bg-muted px-1 rounded">@{schoolIdentifier.toLowerCase().replace(/[^a-z0-9]/g, '') || 'school'}.com</code>) is added automatically<br />
                  • <strong>student_admission_numbers</strong>: admission number(s) of this parent's children, already registered. You can enter the full number (e.g. <code className="bg-muted px-1 rounded">ACHS/01/2025</code>) or just the suffix (e.g. <code className="bg-muted px-1 rounded">01/2025</code> or <code className="bg-muted px-1 rounded">A01/2025</code>) — the system will match automatically. Separate multiple children with a pipe <code className="bg-muted px-1 rounded">|</code><br />
                  • <strong>student_classes</strong>: optional — the class name for each child (same pipe-separated order as admission numbers, e.g. <code className="bg-muted px-1 rounded">Grade 7 A|Grade 8 B</code>). Helps verify the right child is linked. Must match a class name in Manage Classes.<br />
                  • Each admission number must match an existing student exactly<br />
                  • <strong>password</strong>: defaults to the username if left blank<br />
                  • <strong>gmail</strong>: optional Gmail address for email notifications (must end with <code className="bg-muted px-1 rounded">@gmail.com</code>). Leave blank to skip.
                </p>
                <Button variant="ghost" size="sm" className="mt-1" onClick={() => downloadParentTemplate(hasBranches)}>
                  <Download className="w-3 h-3 mr-1" /> Download Template
                </Button>
              </div>
            </div>
          )}

          {limitError && !result && (
            <div className="space-y-4">
              <SubscriptionLimitGate
                current={limitError.current}
                max={limitError.max}
                csvCount={limitError.csvCount}
                resourceLabel="Parents"
              />
              <div className="flex justify-center gap-2">
                <Button variant="outline" onClick={() => { setLimitError(null); if (fileRef.current) fileRef.current.value = ''; }}>
                  {'\u2190'} Back
                </Button>
                <Button onClick={handleClose}>Close</Button>
              </div>
            </div>
          )}

          {preview && !result && !limitError && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                <SummaryStat label="Total" value={preview.length} />
                <SummaryStat label="Valid" value={validCount} tone="emerald" />
                <SummaryStat label="Invalid" value={errorCount} tone={errorCount > 0 ? 'red' : 'muted'} />
                <SummaryStat label="Duplicates" value={duplicateInFile} tone={duplicateInFile > 0 ? 'amber' : 'muted'} />
                <SummaryStat label="Children" value={preview.reduce((sum, r) => sum + (r._matchedStudents?.length || 0), 0)} tone="muted" />
              </div>

              <div className="rounded-lg border border-border overflow-hidden max-h-64 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">#</th>
                      <th className="px-3 py-2 text-left font-medium">Name</th>
                      <th className="px-3 py-2 text-left font-medium">Username</th>
                      <th className="px-3 py-2 text-left font-medium">Children</th>
                      {hasBranches && <th className="px-3 py-2 text-left font-medium">Branch</th>}
                      <th className="px-3 py-2 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((row, i) => (
                      <tr key={i} className={row._errors.length ? 'bg-destructive/5' : 'bg-card'}>
                        <td className="px-3 py-1.5 text-muted-foreground">{row._rowNum}</td>
                        <td className="px-3 py-1.5">{row.full_name || '\u2014'}</td>
                        <td className="px-3 py-1.5">{row.username || '\u2014'}</td>
                        <td className="px-3 py-1.5">
                          {row._matchedStudents?.length ? `${row._matchedStudents.length} child${row._matchedStudents.length > 1 ? 'ren' : ''}` : '\u2014'}
                        </td>
                        {hasBranches && <td className="px-3 py-1.5">{row.branch || (row._matchedStudents?.[0] ? 'inherited' : '\u2014')}</td>}
                        <td className="px-3 py-1.5">
                          {row._errors.length === 0 ? (
                            <span className="text-emerald-600 font-medium">{'\u2713'} OK</span>
                          ) : (
                            <span className="text-destructive" title={row._errors.join('; ')}>
                              <AlertTriangle className="w-3 h-3 inline mr-1" />{row._errors[0]}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {importing && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Importing parents...</span>
                    <span className="font-medium">{progress}%</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div className="h-full bg-primary transition-all duration-200" style={{ width: `${progress}%` }} />
                  </div>
                </div>
              )}

              <div className="flex justify-between gap-2">
                <Button variant="outline" onClick={() => { setPreview(null); if (fileRef.current) fileRef.current.value = ''; }}>
                  {'\u2190'} Change File
                </Button>
                <Button onClick={handleImport} disabled={importing || validCount === 0}>
                  {importing ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Importing...</>
                  ) : (
                    `Import ${validCount} Parents`
                  )}
                </Button>
              </div>
            </div>
          )}

          {result && (
            <ImportReport
              result={result}
              metadata={{
                module: 'Parents',
                schoolName: '',
                schoolIdentifier,
                branchName: null,
                importedBy: currentUser?.full_name || '',
                date: new Date(),
              }}
              onDone={handleClose}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function SummaryStat({ label, value, tone = 'default' }) {
  const tones = {
    default: 'text-foreground',
    emerald: 'text-emerald-600',
    red: 'text-red-600',
    amber: 'text-amber-600',
    muted: 'text-muted-foreground',
  };
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
      <p className={`text-lg font-bold ${tones[tone] || tones.default}`}>{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}