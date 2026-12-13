import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Upload, Download, Loader2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useSubscriptionLimits } from '@/hooks/useSubscriptionLimits';
import { useBranches } from '@/hooks/useBranches';
import { useSchoolAuth } from '@/lib/schoolAuth';
import {
  parseCsvText,
  downloadStudentTemplate,
  isValidEmail,
  SECTIONS,
  logImportExport,
} from '@/lib/csvUtils';
import { formatClassName } from '@/lib/classUtils';
import ImportReport from '@/components/csv/ImportReport';
import SubscriptionLimitGate from '@/components/csv/SubscriptionLimitGate';
import { enqueueImport, pollImportJobs, aggregateJobResults } from '@/lib/importJobQueue';
import { normalizeAdmissionNumber } from '@/lib/admissionNumber';

const REQUIRED_NO_BRANCH = ['full_name', 'admission_number', 'section', 'class_name'];
const REQUIRED_WITH_BRANCH = ['full_name', 'admission_number', 'branch', 'section', 'class_name'];

export default function StudentCsvImport({ classes, departments, onDone }) {
  const { canCreate, limits, adminUser, usage } = useSubscriptionLimits();
  const { hasBranches, activeBranches, isLoading } = useBranches();
  const { currentUser } = useSchoolAuth();

  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [limitError, setLimitError] = useState(null);
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  const requiredCols = hasBranches ? REQUIRED_WITH_BRANCH : REQUIRED_NO_BRANCH;
  const schoolIdentifier = adminUser?.school_identifier || '';

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setLimitError(null);
    setResult(null);

    const reader = new FileReader();
    reader.onload = (ev) => {
      const { headers, rows } = parseCsvText(ev.target.result);
      const missing = requiredCols.filter((c) => !headers.includes(c));
      if (missing.length) {
        toast.error(`CSV missing columns: ${missing.join(', ')}`);
        return;
      }

      // Track admission numbers to detect intra-file duplicates
      const seenAdm = new Map();

      const validated = rows.map((row, i) => {
        const errs = [];
        const warnings = [];

        if (!row.full_name?.trim()) errs.push('full_name required');

        // ── Branch validation (must be resolved BEFORE class matching) ──
        let branch = null;
        if (hasBranches) {
          const branchVal = row.branch?.trim();
          if (!branchVal) {
            errs.push('branch required (multi-branch school)');
          } else {
            branch = activeBranches.find(
              (b) =>
                b.branch_name.toLowerCase() === branchVal.toLowerCase() ||
                b.branch_identifier.toLowerCase() === branchVal.toLowerCase()
            );
            if (!branch) errs.push(`branch "${branchVal}" not found`);
          }
        }

        if (!SECTIONS.includes(row.section?.trim())) {
          errs.push(`section must be one of: ${SECTIONS.join(', ')}`);
        }

        // ── Class matching (by name + branch for branch schools) ──────
        // The class's section_letter is used in the admission number.
        // Match against both the raw name AND the formatted name (name + section_letter),
        // so "Grade 7 A" in the CSV matches a class stored as { name: "Grade 7", section_letter: "A" }.
        const className = row.class_name?.trim();
        const classNameLower = className?.toLowerCase();
        const cls = className
          ? classes.find((c) => {
              const rawName = c.name?.toLowerCase();
              const formattedName = formatClassName(c)?.toLowerCase();
              if (classNameLower !== rawName && classNameLower !== formattedName) return false;
              if (hasBranches && branch) return c.branch_id === branch.id;
              return true;
            })
          : null;
        if (!className) errs.push('class_name required');
        else if (!cls) errs.push(`class "${className}" not found${hasBranches && branch ? ` in branch "${branch.branch_name}"` : ''}`);

        // ── Admission number normalization (uses centralized function) ──
        // The section letter comes from the matched Class's section_letter
        // field, not from a branch config.
        let finalAdm = null;
        if (!row.admission_number?.trim()) {
          errs.push('admission_number required');
        } else {
          const branchIdForPrefix = branch ? branch.branch_identifier : null;
          const classSectionLetter = cls?.section_letter || '';
          finalAdm = normalizeAdmissionNumber(schoolIdentifier, branchIdForPrefix, row.admission_number.trim(), classSectionLetter);
          const admLower = finalAdm.toLowerCase();
          if (seenAdm.has(admLower)) {
            errs.push(`duplicate admission number (first seen at row ${seenAdm.get(admLower)})`);
          } else {
            seenAdm.set(admLower, i + 2);
          }
        }

        if (row.email?.trim() && !isValidEmail(row.email)) {
          errs.push('invalid email format');
        }

        let dept = null;
        if (row.department?.trim()) {
          dept = departments.find((d) => d.name.toLowerCase() === row.department.trim().toLowerCase());
          if (!dept) errs.push(`department "${row.department}" not found`);
        }

        return {
          ...row,
          _rowNum: i + 2,
          _errors: errs,
          _warnings: warnings,
          _class: cls,
          _branch: branch,
          _dept: dept,
          _finalAdm: finalAdm,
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

    let existingCount = usage.students || 0;

    // ── Subscription limit check ──────────────────────────────────
    const limitCheck = canCreate('students', valid.length);
    if (!limitCheck.allowed) {
      setLimitError({ current: existingCount, max: limits.students, csvCount: valid.length });
      await logImportExport({
        operationType: 'import',
        module: 'students',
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
    // time won't time out.  The component polls every 3s until all
    // jobs complete, then shows the aggregated report.
    setImporting(true);
    setProgress(10);
    try {
      const rows = valid.map((row) => ({
        full_name: row.full_name.trim(),
        admission_suffix: row.admission_number.trim(),
        section: row.section.trim(),
        class_id: row._class.id,
        class_section_letter: row._class?.section_letter || '',
        branch_identifier: hasBranches ? (row._branch?.branch_identifier || '') : null,
        email: row.email?.trim() || null,
        password: row.password?.trim() || null,
        department_id: row._dept?.id || null,
        _rowNum: row._rowNum,
      }));

      let reportResult;
      try {
        // Primary: background job queue (backend function).
        const jobIds = await enqueueImport('studentData', currentUser.id, rows);
        setProgress(30);

        let allDone = false;
        let pollCount = 0;
        const MAX_POLLS = 40;
        while (!allDone && pollCount < MAX_POLLS) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          const pollResult = await pollImportJobs('studentData', currentUser.id, jobIds);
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

        const finalPoll = await pollImportJobs('studentData', currentUser.id, jobIds);
        reportResult = aggregateJobResults(finalPoll.jobs, valid.length);
      } catch (backendErr) {
        // Fallback: client-side import when the backend function is
        // unavailable (integration credits exhausted).  Processes rows
        // directly via the entity API — no backend function, no credits.
        setProgress(40);
        const { clientSideStudentImport } = await import('@/lib/clientStudentImport');
        reportResult = await clientSideStudentImport(
          rows,
          currentUser.school_id,
          schoolIdentifier,
          hasBranches,
          activeBranches
        );
        setProgress(90);
      }
      setResult(reportResult);

      await logImportExport({
        operationType: 'import',
        module: 'students',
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
            <DialogTitle>Bulk Import Students (CSV)</DialogTitle>
          </DialogHeader>

          {/* ── Upload step ─────────────────────────────────────────── */}
          {!preview && !result && !limitError && (
            <div className="space-y-4">
              <div className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center space-y-3">
                <Upload className="w-8 h-8 text-muted-foreground mx-auto" />
                <p className="text-sm text-muted-foreground">Upload a CSV file with student data</p>
                <Button onClick={() => fileRef.current.click()} disabled={isLoading}>
                  {isLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  Choose File
                </Button>
                <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleFile} />
              </div>

              <div className="rounded-lg border border-border bg-card p-4 space-y-2">
                <p className="text-sm font-medium">Required columns:</p>
                <div className="flex flex-wrap gap-1">
                  {requiredCols.map((c) => (
                    <code key={c} className="text-xs bg-muted px-1.5 py-0.5 rounded">{c}</code>
                  ))}
                </div>
                <p className="text-sm font-medium mt-2">Optional columns:</p>
                <div className="flex flex-wrap gap-1">
                  {['department', 'email', 'password'].map((c) => (
                    <code key={c} className="text-xs bg-muted px-1.5 py-0.5 rounded">{c}</code>
                  ))}
                </div>
                {hasBranches && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-2">
                    <AlertTriangle className="w-3 h-3 inline mr-1" />
                    Multi-branch school — the <strong>branch</strong> column is required and must match an existing branch name or identifier.
                  </p>
                )}
                <p className="text-xs text-muted-foreground mt-2">
                  • <strong>admission_number</strong>: enter the suffix only (e.g. 01/2025) — the <strong>{schoolIdentifier || 'school'}</strong> prefix is added automatically. If you paste a full admission number that already starts with the prefix, it is kept as-is (no double-prefixing).<br />
                  • <strong>section</strong>: Primary | Junior Secondary | Senior Secondary<br />
                  • <strong>class_name</strong>: must match an existing class name exactly. The class's section letter (A, B, C) is automatically included in the admission number.<br />
                  • <strong>password</strong>: defaults to the admission suffix if left blank
                </p>
                <Button variant="ghost" size="sm" className="mt-1" onClick={() => downloadStudentTemplate(hasBranches)}>
                  <Download className="w-3 h-3 mr-1" /> Download Template
                </Button>
              </div>
            </div>
          )}

          {/* ── Subscription limit rejection ────────────────────────── */}
          {limitError && !result && (
            <div className="space-y-4">
              <SubscriptionLimitGate
                current={limitError.current}
                max={limitError.max}
                csvCount={limitError.csvCount}
                resourceLabel="Students"
              />
              <div className="flex justify-center gap-2">
                <Button variant="outline" onClick={() => { setLimitError(null); if (fileRef.current) fileRef.current.value = ''; }}>
                  ← Back
                </Button>
                <Button onClick={handleClose}>Close</Button>
              </div>
            </div>
          )}

          {/* ── Preview step ────────────────────────────────────────── */}
          {preview && !result && !limitError && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                <SummaryStat label="Total" value={preview.length} />
                <SummaryStat label="Valid" value={validCount} tone="emerald" />
                <SummaryStat label="Invalid" value={errorCount} tone={errorCount > 0 ? 'red' : 'muted'} />
                <SummaryStat label="Duplicates" value={duplicateInFile} tone={duplicateInFile > 0 ? 'amber' : 'muted'} />
                <SummaryStat label="Branches" value={hasBranches ? activeBranches.length : 'N/A'} tone="muted" />
              </div>

              <div className="rounded-lg border border-border overflow-hidden max-h-64 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">#</th>
                      <th className="px-3 py-2 text-left font-medium">Name</th>
                      <th className="px-3 py-2 text-left font-medium">Adm. No.</th>
                      {hasBranches && <th className="px-3 py-2 text-left font-medium">Branch</th>}
                      <th className="px-3 py-2 text-left font-medium">Class</th>
                      <th className="px-3 py-2 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((row, i) => (
                      <tr key={i} className={row._errors.length ? 'bg-destructive/5' : 'bg-card'}>
                        <td className="px-3 py-1.5 text-muted-foreground">{row._rowNum}</td>
                        <td className="px-3 py-1.5">{row.full_name || '\u2014'}</td>
                        <td className="px-3 py-1.5">
                          {row._finalAdm || row.admission_number || '\u2014'}
                          {row._finalAdm && row.admission_number && row._finalAdm !== row.admission_number && (
                            <span className="block text-[10px] text-muted-foreground">from: {row.admission_number}</span>
                          )}
                        </td>
                        {hasBranches && <td className="px-3 py-1.5">{row.branch || '\u2014'}</td>}
                        <td className="px-3 py-1.5">{row.class_name || '\u2014'}</td>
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
                    <span className="text-muted-foreground">Importing students...</span>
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
                    `Import ${validCount} Students`
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* ── Import report ───────────────────────────────────────── */}
          {result && (
            <ImportReport
              result={result}
              metadata={{
                module: 'Students',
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