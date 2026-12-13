import React, { useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Upload, Download, CheckCircle2, XCircle, Loader2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { parseCsvText } from '@/lib/csvUtils';

const REQUIRED_COLS = ['name', 'section'];
const SECTIONS = ['Primary', 'Junior Secondary', 'Senior Secondary'];

function downloadTemplate() {
  const csv = [
    'name,section,class_teacher_name',
    'Primary 1,Primary,',
    'JSS1,Junior Secondary,Mrs. Ade Johnson',
    'SSS2,Senior Secondary,Mr. Bola Ige',
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'classes_import_template.csv';
  a.click(); URL.revokeObjectURL(url);
}

export default function ClassCsvImport({ staff, onDone }) {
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
        if (!row.name) errs.push('name required');
        if (!SECTIONS.includes(row.section)) errs.push(`section must be one of: ${SECTIONS.join(', ')}`);
        let teacher = null;
        if (row.class_teacher_name?.trim()) {
          teacher = staff.find(s => s.full_name?.toLowerCase() === row.class_teacher_name.trim().toLowerCase());
          if (!teacher) errs.push(`teacher "${row.class_teacher_name}" not found`);
        }
        return { ...row, _rowNum: i + 2, _errors: errs, _teacher: teacher };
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

    let existingNames = new Set();
    try {
      const existing = await base44.entities.Class.list('name', 5000);
      existing.forEach(c => existingNames.add(c.name?.trim().toLowerCase()));
    } catch (_) { /* proceed without duplicate check */ }

    for (const row of valid) {
      try {
        const name = row.name.trim();
        if (existingNames.has(name.toLowerCase())) {
          failedRows.push({ ...row, _failReason: 'Class name already exists' });
          failed++; continue;
        }
        const data = { name, section: row.section };
        if (row._teacher) data.class_teacher_id = row._teacher.id;
        await base44.entities.Class.create(data);
        existingNames.add(name.toLowerCase());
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
            <DialogTitle>Bulk Import Classes (CSV)</DialogTitle>
          </DialogHeader>

          {!preview && !result && (
            <div className="space-y-4">
              <div className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center space-y-3">
                <Upload className="w-8 h-8 text-muted-foreground mx-auto" />
                <p className="text-sm text-muted-foreground">Upload a CSV file with class data</p>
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
                  {['class_teacher_name'].map(c => <code key={c} className="text-xs bg-muted px-1.5 py-0.5 rounded">{c}</code>)}
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  • <strong>section</strong>: Primary | Junior Secondary | Senior Secondary<br/>
                  • <strong>class_teacher_name</strong>: must match an existing staff member's full name exactly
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
                      <th className="px-3 py-2 text-left font-medium">Teacher</th>
                      <th className="px-3 py-2 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((row, i) => (
                      <tr key={i} className={row._errors.length ? 'bg-destructive/5' : 'bg-card'}>
                        <td className="px-3 py-1.5 text-muted-foreground">{row._rowNum}</td>
                        <td className="px-3 py-1.5">{row.name || '—'}</td>
                        <td className="px-3 py-1.5">{row.section || '—'}</td>
                        <td className="px-3 py-1.5">{row.class_teacher_name || '—'}</td>
                        <td className="px-3 py-1.5">
                          {row._errors.length === 0
                            ? <span className="text-emerald-600 font-medium">✓ OK</span>
                            : <span className="text-destructive" title={row._errors.join('; ')}>
                                <AlertTriangle className="w-3 h-3 inline mr-1" />{row._errors[0]}
                              </span>}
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
                  {importing ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Importing...</> : `Import ${validCount} Classes`}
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