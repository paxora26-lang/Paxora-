import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Upload, Download, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { parseCsvText } from '@/lib/csvUtils';

const REQUIRED_COLS = ['question', 'type'];

function downloadTemplate() {
  const csv = [
    'question,type,option_a,option_b,option_c,option_d,correct_answer',
    'What is 2 + 2?,mcq,1,2,3,4,D',
    'The capital of France is ___,mcq,London,Paris,Berlin,Madrid,B',
    'Explain the process of photosynthesis.,theory,,,',
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'cbt_questions_template.csv';
  a.click(); URL.revokeObjectURL(url);
}

export default function CbtCsvImport({ onImport }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fileName = file.name.toLowerCase();
    if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
      toast.error('Excel files are not supported. Please save as CSV (.csv) first.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const { headers, rows } = parseCsvText(ev.target.result);
      const missing = REQUIRED_COLS.filter((c) => !headers.includes(c));
      if (missing.length) {
        toast.error(`CSV missing columns: ${missing.join(', ')}`);
        return;
      }
      const validated = rows.map((row, i) => {
        const errs = [];
        if (!row.question?.trim()) errs.push('question required');
        const type = (row.type || 'mcq').trim().toLowerCase();
        if (!['mcq', 'theory'].includes(type)) errs.push('type must be mcq or theory');

        const options = [
          { text: '', isCorrect: false },
          { text: '', isCorrect: false },
          { text: '', isCorrect: false },
          { text: '', isCorrect: false },
        ];
        let correctIndex = -1;

        if (type === 'mcq') {
          ['option_a', 'option_b', 'option_c', 'option_d'].forEach((key, idx) => {
            if (row[key]?.trim()) options[idx].text = row[key].trim();
          });
          if (options.filter((o) => o.text).length < 2) errs.push('MCQ needs at least 2 options');

          const correct = (row.correct_answer || '').trim().toUpperCase();
          if (!correct) {
            errs.push('correct_answer required (A/B/C/D)');
          } else {
            const map = { A: 0, B: 1, C: 2, D: 3 };
            if (!(correct in map)) {
              errs.push('correct_answer must be A, B, C, or D');
            } else {
              correctIndex = map[correct];
              if (!options[correctIndex].text) errs.push(`correct answer ${correct} has no option text`);
            }
          }
        }

        return {
          ...row,
          _type: type,
          _options: options,
          _correctIndex: correctIndex,
          _rowNum: i + 2,
          _errors: errs,
        };
      });
      setPreview(validated);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImport = () => {
    const valid = preview.filter((r) => r._errors.length === 0);
    if (!valid.length) { toast.error('No valid questions to import'); return; }
    const questions = valid.map((r) => {
      if (r._type === 'mcq') {
        const options = r._options.map((o, i) => ({
          text: o.text,
          isCorrect: i === r._correctIndex,
        }));
        return { question: r.question.trim(), type: 'mcq', options };
      }
      return {
        question: r.question.trim(),
        type: 'theory',
        options: [
          { text: '', isCorrect: false },
          { text: '', isCorrect: false },
          { text: '', isCorrect: false },
          { text: '', isCorrect: false },
        ],
      };
    });
    onImport(questions);
    toast.success(`${questions.length} question${questions.length !== 1 ? 's' : ''} imported`);
    handleClose();
  };

  const handleClose = () => { setOpen(false); setPreview(null); };

  const errorCount = preview?.filter((r) => r._errors.length > 0).length ?? 0;
  const validCount = preview ? preview.length - errorCount : 0;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Upload className="w-4 h-4 mr-1" /> Import Questions
      </Button>

      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import Questions (CSV)</DialogTitle>
          </DialogHeader>

          {!preview && (
            <div className="space-y-4">
              <div className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center space-y-3">
                <Upload className="w-8 h-8 text-muted-foreground mx-auto" />
                <p className="text-sm text-muted-foreground">Upload a CSV file with questions</p>
                <Button onClick={() => fileRef.current.click()}>Choose CSV File</Button>
                <input ref={fileRef} type="file" accept=".csv,text/csv,application/vnd.ms-excel,text/plain" className="hidden" onChange={handleFile} />
              </div>

              <div className="rounded-lg border border-border bg-card p-4 space-y-2">
                <p className="text-sm font-medium">Required columns:</p>
                <div className="flex flex-wrap gap-1">
                  {REQUIRED_COLS.map((c) => (
                    <code key={c} className="text-xs bg-muted px-1.5 py-0.5 rounded">{c}</code>
                  ))}
                </div>
                <p className="text-sm font-medium mt-2">Optional columns (for MCQ):</p>
                <div className="flex flex-wrap gap-1">
                  {['option_a', 'option_b', 'option_c', 'option_d', 'correct_answer'].map((c) => (
                    <code key={c} className="text-xs bg-muted px-1.5 py-0.5 rounded">{c}</code>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  • <strong>type</strong>: mcq or theory<br />
                  • <strong>correct_answer</strong>: A, B, C, or D (required for MCQ, ignored for theory)<br />
                  • Theory questions only need the question and type columns<br />
                  • Imported questions are appended to the existing list
                </p>
                <Button variant="ghost" size="sm" className="mt-1" onClick={downloadTemplate}>
                  <Download className="w-3 h-3 mr-1" /> Download Template
                </Button>
              </div>
            </div>
          )}

          {preview && (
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
                      <th className="px-3 py-2 text-left font-medium">Question</th>
                      <th className="px-3 py-2 text-left font-medium">Type</th>
                      <th className="px-3 py-2 text-left font-medium">Correct</th>
                      <th className="px-3 py-2 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((row, i) => (
                      <tr key={i} className={row._errors.length ? 'bg-destructive/5' : 'bg-card'}>
                        <td className="px-3 py-1.5 text-muted-foreground">{row._rowNum}</td>
                        <td className="px-3 py-1.5 max-w-[200px] truncate">{row.question || '—'}</td>
                        <td className="px-3 py-1.5">{row._type}</td>
                        <td className="px-3 py-1.5">{row._type === 'mcq' ? (row.correct_answer || '—') : 'N/A'}</td>
                        <td className="px-3 py-1.5">
                          {row._errors.length === 0 ? (
                            <span className="text-emerald-600 font-medium">✓ OK</span>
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

              <div className="flex justify-between gap-2">
                <Button variant="outline" onClick={() => { setPreview(null); if (fileRef.current) fileRef.current.value = ''; }}>
                  ← Change File
                </Button>
                <Button onClick={handleImport} disabled={validCount === 0}>
                  Import {validCount} Question{validCount !== 1 ? 's' : ''}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}