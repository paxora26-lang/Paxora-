import React, { useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Upload, Download, CheckCircle2, XCircle, Loader2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { parseCsvText } from '@/lib/csvUtils';

const REQUIRED_COLS = ['name', 'section'];
const VALID_SECTIONS = ['Primary', 'Junior Secondary', 'Senior Secondary', 'All Secondary', 'Both'];

function downloadTemplate() {
  const csv = [
    'name,section,department,is_active',
    'Mathematics,Primary,,true',
    'English Language,Junior Secondary,,true',
    'Physics,Senior Secondary,Science,true',
    'Civic Education,All Secondary,,true',
    'Basic Science,Both,,true',
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'subjects_import_template.csv';
  a.click(); URL.revokeObjectURL(url);
}

export default function SubjectCsvImport({ departments, onDone }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const { headers, rows } = parseCsvText(ev.target.result);
      const missing = REQUIRED_COLS.filter(c => !headers.includes(c));
      if (missing.length) {
        toast.error(`CSV missing columns: ${missing.join(', ')}`);
        return;
      }
      const validated = rows.map((row, i) => {
        const errs = [];
        if (!row.name?.trim()) errs.push('name required');
        if (!row.section?.trim()) errs.push('section required');
        else if (!VALID_SECTIONS.includes(row.section.trim())) errs.push(`section must be one of: ${VALID_SECTIONS.join(', ')}`);
        const dept = row.department?.trim()
          ? departments.find(d => d.name.toLowerCase() === row.department.trim().toLowerCase())
          : null;
        if (row.department?.trim() && !dept) errs.push(`department "${row.department}" not found`);
        let isActive = true;
        if (row.is_active?.trim()) {
          const v = row.is_active.trim().toLowerCase();
          if (v === 'false' || v === 'no' || v === '0') isActive = false;
        }
        return { ...row, _rowNum: i + 2, _errors: errs, _dept: dept, _is_active: isActive };
      });
      setPreview(validated);
      setResult(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImport = async () => {
    if (!preview) return;
    const valid = preview.filter(r => r._errors.length === 0);
    if (!valid.length) { toast.error('No valid rows to import'); return; }

    setImporting(true);
    let success = 0, failed = 0;
    const failedRows = [];

    // Pre-fetch existing subject names to avoid duplicates
    let existingNames = new Set();
    try {
      const existing = await base44.entities.Subject.list('name', 5000);
      existing.forEach(s => existingNames.add(s.name?.trim().toLowerCase()));
    } catch (_) { /* proceed without duplicate check if this fails */ }

    for (const row of valid) {
      try {
        const subjName = row.name.trim();
        if (existingNames.has(subjName.toLowerCase())) {
          failedRows.push({ ...row, _failReason: 'Subject already exists' });
          failed++; continue;
        }
        const data = {
          name: subjName,
          section: row.section.trim(),
          is_active: row._is_active,
        };
        if (row._dept) data.department_id = row._dept.id;
        await base44.entities.Subject.create(data);
        existingNames.add(subjName.toLowerCase());
        success++;
      } catch (err) {
        failedRows.push({ ...row, _failReason: err?.message || 'Unknown error' });
        failed++;
      }
    }

    setImporting(false);
    setResult({ success, failed, failedRows });
    if (success > 0) onDone();
  };

  const handleClose = () => {
    setOpen(false);
    setPreview(null);
    setResult(null);
  };

  const errorCount = preview?.filter(r => r._errors.length > 0).length ?? 0;
  const validCount = preview ? preview.length - errorCount : 0;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Upload className="w-4 h-4 mr-1" /> Import CSV
      </Button>

      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Bulk Import Subjects (CSV)</DialogTitle>
          </DialogHeader>

          {!preview && !result && (
            <div className="space-y-4">
              <div className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center space-y-3">
                <Upload className="w-8 h-8 text-muted-foreground mx-auto" />
                <p className="text-sm text-muted-foreground">Upload a CSV file with subject data</p>
                <Button onClick={() => fileRef.current.click()}>Choose File</Button>
                <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleFile} />
              </div>

              <div className="rounded-lg border border-border bg-card p-4 space-y-2">
                <p className="text-sm font-medium">Required columns:</p>
                <div className="flex flex-wrap gap-1">
                  {REQUIRED_COLS.map(c => <code key={c} className="text-xs bg-muted px-1.5 py-0.5 rounded">{c}</code>)}
                </div>
                <p className="text-sm font-medium mt-2">Optional columns:</p>
                <div className="flex flex-wrap gap-1">
                  {['department', 'is_active'].map(c => <code key={c} className="text-xs bg-muted px-1.5 py-0.5 rounded">{c}</code>)}
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  • <strong>section</strong>: Primary | Junior Secondary | Senior Secondary | All Secondary | Both<br/>
                  • <strong>department</strong>: must match an existing department name (for Senior Secondary subjects)<br/>
                  • <strong>is_active</strong>: true/false (defaults to true)
                </p>
                <Button variant="ghost" size="sm" className="mt-1" onClick={downloadTemplate}>
                  <Download className="w-3 h-3 mr-1" /> Download Template
                </Button>
              </div>
            </div>
          )}

          {preview && !result && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 text-sm">
                <span className="flex items-center gap-1 text-emerald-600 font-medium">
                  <CheckCircle2 className="w-4 h-4" /> {validCount} valid
                </span>
                {errorCount > 0 && (
                  <span className="flex items-center gap-1 text-destructive font-medium">
                    <XCircle className="w-4 h-4" /> {errorCount} with errors (will be skipped)
                  </span>
                )}
              </div>

              <div className="rounded-lg border border-border overflow-hidden max-h-64 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">#</th>
                      <th className="px-3 py-2 text-left font-medium">Name</th>
                      <th className="px-3 py-2 text-left font-medium">Section</th>
                      <th className="px-3 py-2 text-left font-medium">Department</th>
                      <th className="px-3 py-2 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((row, i) => (
                      <tr key={i} className={row._errors.length ? 'bg-destructive/5' : 'bg-card'}>
                        <td className="px-3 py-1.5 text-muted-foreground">{row._rowNum}</td>
                        <td className="px-3 py-1.5">{row.name || '—'}</td>
                        <td className="px-3 py-1.5">{row.section || '—'}</td>
                        <td className="px-3 py-1.5">{row.department || '—'}</td>
                        <td className="px-3 py-1.5">
                          {row._errors.length === 0
                            ? <span className="text-emerald-600 font-medium">✓ OK</span>
                            : <span className="text-destructive" title={row._errors.join('; ')}>
                                <AlertTriangle className="w-3 h-3 inline mr-1" />{row._errors[0]}
                              </span>
                          }
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between gap-2">
                <Button variant="outline" onClick={() => { setPreview(null); fileRef.current && (fileRef.current.value = ''); }}>
                  ← Change File
                </Button>
                <Button onClick={handleImport} disabled={importing || validCount === 0}>
                  {importing ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Importing...</> : `Import ${validCount} Subjects`}
                </Button>
              </div>
            </div>
          )}

          {result && (
            <div className="space-y-4 text-center py-4">
              <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
              <div>
                <p className="text-lg font-semibold">Import Complete</p>
                <p className="text-sm text-muted-foreground mt-1">
                  <span className="text-emerald-600 font-medium">{result.success} imported successfully</span>
                  {result.failed > 0 && <span className="text-destructive font-medium"> · {result.failed} failed</span>}
                </p>
              </div>
              {result.failedRows?.length > 0 && (
                <div className="text-left rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-1 max-h-40 overflow-y-auto">
                  <p className="text-xs font-medium text-destructive mb-2">Failed rows:</p>
                  {result.failedRows.map((r, i) => (
                    <p key={i} className="text-xs text-muted-foreground">
                      Row {r._rowNum} — {r.name} ({r.section}): {r._failReason}
                    </p>
                  ))}
                </div>
              )}
              <Button onClick={handleClose}>Done</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}