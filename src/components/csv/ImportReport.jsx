import React from 'react';
import { CheckCircle2, XCircle, AlertTriangle, Download, FileSpreadsheet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadImportReport } from '@/lib/csvUtils';

/**
 * Reusable Import Report component.
 *
 * Shown after every CSV import.  Displays:
 *   • Summary stats (total, imported, skipped, duplicates)
 *   • Metadata (module, school, branch, imported by, date, time)
 *   • Warnings list
 *   • Skipped records table
 *   • Download Report button (CSV)
 *
 * Props:
 *   result   — { success, failed, totalRows, failedRows, duplicateRows, warnings }
 *   metadata — { module, schoolName, schoolIdentifier, branchName, importedBy, date }
 *   onDone   — callback for the "Done" button
 */
export default function ImportReport({ result, metadata, onDone }) {
  const {
    success = 0,
    failed = 0,
    totalRows = 0,
    failedRows = [],
    duplicateRows = 0,
    warnings = [],
  } = result || {};

  const { module, schoolName, schoolIdentifier, branchName, importedBy, date = new Date() } = metadata || {};

  const isSuccess = failed === 0 && success > 0;
  const isPartial = failed > 0 && success > 0;
  const isFailed = success === 0 && failed > 0;

  const handleDownload = () => {
    downloadImportReport({ result, metadata });
  };

  const headerIcon = isSuccess ? (
    <CheckCircle2 className="w-7 h-7 text-emerald-600" />
  ) : isFailed ? (
    <XCircle className="w-7 h-7 text-red-600" />
  ) : (
    <AlertTriangle className="w-7 h-7 text-amber-600" />
  );

  const headerBg = isSuccess
    ? 'bg-emerald-500/10'
    : isFailed
      ? 'bg-red-500/10'
      : 'bg-amber-500/10';

  const headerText = isSuccess
    ? 'Import Complete'
    : isFailed
      ? 'Import Failed'
      : 'Import Partially Complete';

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="text-center space-y-2">
        <div className={`w-14 h-14 rounded-full mx-auto flex items-center justify-center ${headerBg}`}>
          {headerIcon}
        </div>
        <h3 className="text-lg font-semibold text-foreground">{headerText}</h3>
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-emerald-600">{success} imported</span>
          {failed > 0 && <span className="text-red-600 font-medium"> · {failed} skipped</span>}
          {duplicateRows > 0 && <span className="text-amber-600 font-medium"> · {duplicateRows} duplicates</span>}
        </p>
      </div>

      {/* Metadata */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-border bg-muted/30 p-4 text-sm">
        <MetaRow label="Module" value={module} />
        <MetaRow label="School" value={schoolName ? `${schoolName}${schoolIdentifier ? ` (${schoolIdentifier})` : ''}` : '\u2014'} />
        {branchName && <MetaRow label="Branch" value={branchName} />}
        <MetaRow label="Imported By" value={importedBy || '\u2014'} />
        <MetaRow label="Date" value={date.toLocaleDateString()} />
        <MetaRow label="Time" value={date.toLocaleTimeString()} />
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatBox label="Total" value={totalRows} />
        <StatBox label="Imported" value={success} tone="emerald" />
        <StatBox label="Skipped" value={failed} tone={failed > 0 ? 'red' : 'muted'} />
        <StatBox label="Duplicates" value={duplicateRows} tone={duplicateRows > 0 ? 'amber' : 'muted'} />
      </div>

      {/* Warnings */}
      {warnings.length > 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-500/20 bg-amber-50 dark:bg-amber-500/5 p-3 space-y-1">
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" /> Warnings ({warnings.length})
          </p>
          <div className="space-y-0.5 max-h-32 overflow-y-auto">
            {warnings.map((w, i) => (
              <p key={i} className="text-xs text-amber-600 dark:text-amber-500">\u2022 {w}</p>
            ))}
          </div>
        </div>
      )}

      {/* Skipped records */}
      {failedRows.length > 0 && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-2">
          <p className="text-xs font-medium text-destructive flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5" /> Skipped Records ({failedRows.length})
          </p>
          <div className="max-h-48 overflow-y-auto rounded border border-destructive/10">
            <table className="w-full text-xs">
              <thead className="bg-destructive/10 sticky top-0">
                <tr>
                  <th className="px-2 py-1.5 text-left font-medium text-destructive">Row</th>
                  <th className="px-2 py-1.5 text-left font-medium text-destructive">Record</th>
                  <th className="px-2 py-1.5 text-left font-medium text-destructive">Reason</th>
                </tr>
              </thead>
              <tbody>
                {failedRows.map((r, i) => (
                  <tr key={i} className="border-t border-destructive/10">
                    <td className="px-2 py-1.5 text-muted-foreground">{r._rowNum}</td>
                    <td className="px-2 py-1.5 text-foreground">
                      {r.full_name || r.name || r.email || '\u2014'}
                    </td>
                    <td className="px-2 py-1.5 text-destructive">{r._failReason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2 justify-center pt-2">
        <Button variant="outline" onClick={handleDownload}>
          <Download className="w-4 h-4 mr-1.5" /> Download Report
        </Button>
        {onDone && (
          <Button onClick={onDone}>
            <FileSpreadsheet className="w-4 h-4 mr-1.5" /> Done
          </Button>
        )}
      </div>
    </div>
  );
}

function MetaRow({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-foreground text-right truncate">{value}</span>
    </div>
  );
}

function StatBox({ label, value, tone = 'default' }) {
  const tones = {
    default: 'text-foreground',
    emerald: 'text-emerald-600',
    red: 'text-red-600',
    amber: 'text-amber-600',
    muted: 'text-muted-foreground',
  };
  return (
    <div className="rounded-lg border border-border bg-card p-3 text-center">
      <p className={`text-2xl font-bold ${tones[tone] || tones.default}`}>{value}</p>
      <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
    </div>
  );
}