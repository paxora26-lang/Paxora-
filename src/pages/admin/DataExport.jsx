import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Download, Loader2, Database, Filter, Building2 } from 'lucide-react';
import { toast } from 'sonner';
import ClassExport from '@/components/export/ClassExport';
import { useBranches } from '@/hooks/useBranches';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { useSubscriptionLimits } from '@/hooks/useSubscriptionLimits';
import { logImportExport } from '@/lib/csvUtils';
import { fetchAllPaginated } from '@/lib/paginatedExport';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';

function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadCsvRows(rows, filename) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const lines = [keys.join(',')];
  for (const row of rows) {
    lines.push(keys.map((k) => {
      const val = row[k] == null ? '' : String(row[k]);
      return val.includes(',') || val.includes('"') || val.includes('\n')
        ? `"${val.replace(/"/g, '""')}"`
        : val;
    }).join(','));
  }
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Session-aware datasets (can be filtered by academic session) ──────────
const SESSION_DATASETS = new Set(['scores', 'payments', 'attendance']);
// ── Class-aware datasets (can be filtered by class) ────────────────────────
const CLASS_DATASETS = new Set(['students']);
// ── Branch-aware datasets (can be filtered by branch) ──────────────────────
const BRANCH_DATASETS = new Set(['students', 'staff', 'parents', 'classes']);

const DATASETS = [
  { key: 'students', label: 'Students', entity: 'Student', icon: '\uD83C\uDF93' },
  { key: 'staff', label: 'Staff Members', entity: 'StaffMember', icon: '\uD83D\uDC69\u200D\uD83C\uDFEB' },
  { key: 'parents', label: 'Parents', entity: 'Parent', icon: '\uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC66' },
  { key: 'scores', label: 'Scores / Results', entity: 'Score', icon: '\uD83D\uDCCA' },
  { key: 'payments', label: 'Fees & Payments', entity: 'Payment', icon: '\uD83D\uDCB0' },
  { key: 'sessions', label: 'Sessions', entity: 'Session', icon: '\uD83D\uDCC5' },
  { key: 'departments', label: 'Departments', entity: 'Department', icon: '\uD83C\uDFDB\uFE0F' },
  { key: 'classes', label: 'Classes', entity: 'Class', icon: '\uD83D\uDCDA' },
  { key: 'subjects', label: 'Subjects', entity: 'Subject', icon: '\uD83D\uDCD6' },
  { key: 'attendance', label: 'Attendance', entity: 'Attendance', icon: '\uD83D\uDCCB' },
];

export default function DataExport() {
  const [exporting, setExporting] = useState(null);
  const [exportAll, setExportAll] = useState(false);
  const [exportProgress, setExportProgress] = useState(null);
  const [filters, setFilters] = useState({ branchId: '', sessionId: '', classId: '' });

  const { hasBranches, branches } = useBranches();
  const { currentUser } = useSchoolAuth();
  const { adminUser } = useSubscriptionLimits();
  const schoolIdentifier = adminUser?.school_identifier || '';

  // Fetch sessions and classes for filter dropdowns
  const { data: sessions = [] } = useQuery({
    queryKey: ['sessions-export'],
    queryFn: () => base44.entities.Session.list('-created_date', 200),
    staleTime: 60000,
  });

  const { data: classes = [] } = useQuery({
    queryKey: ['classes-export'],
    queryFn: () => base44.entities.Class.list('name', 200),
    staleTime: 60000,
  });

  // Build a branch lookup map for enrichment
  const branchMap = useMemo(() => {
    const map = {};
    branches.forEach((b) => { map[b.id] = b.branch_name; });
    return map;
  }, [branches]);

  // Apply filters to exported data
  const applyFilters = (data, datasetKey) => {
    let filtered = data;
    if (filters.branchId && BRANCH_DATASETS.has(datasetKey)) {
      filtered = filtered.filter((r) => r.branch_id === filters.branchId);
    }
    if (filters.sessionId && SESSION_DATASETS.has(datasetKey)) {
      filtered = filtered.filter((r) => r.session === filters.sessionId);
    }
    if (filters.classId && CLASS_DATASETS.has(datasetKey)) {
      filtered = filtered.filter((r) => r.class_id === filters.classId);
    }
    return filtered;
  };

  // Enrich records with school_identifier and branch_name
  const enrichData = (data) =>
    data.map((r) => ({
      ...r,
      school_identifier: schoolIdentifier,
      branch_name: r.branch_id ? branchMap[r.branch_id] || '' : '',
    }));

  const handleExport = async (dataset, format = 'json') => {
    setExporting(dataset.key);
    setExportProgress(0);
    try {
      // Paginated fetch — loads records in batches of 500 to prevent
      // browser crashes and API timeouts on schools with 100,000+ records.
      let data = await fetchAllPaginated(
        base44.entities[dataset.entity],
        {},
        '-created_date',
        500,
        (count) => setExportProgress(count)
      );
      data = applyFilters(data, dataset.key);
      data = enrichData(data);

      if (data.length === 0) {
        toast.error(`No ${dataset.label.toLowerCase()} found for the selected filters`);
        setExporting(null);
        setExportProgress(null);
        return;
      }

      const ts = new Date().toISOString().split('T')[0];
      const filename = `${dataset.key}_${ts}.${format}`;
      if (format === 'json') downloadJson(data, filename);
      else downloadCsvRows(data, filename);

      toast.success(`${data.length} ${dataset.label} exported as ${format.toUpperCase()}`);

      // ── Audit log ─────────────────────────────────────────────
      await logImportExport({
        operationType: 'export',
        module: dataset.key,
        recordsTotal: data.length,
        recordsExported: data.length,
        result: 'success',
        filtersApplied: {
          branch: filters.branchId || null,
          session: filters.sessionId || null,
          class: filters.classId || null,
        },
        fileFormat: format,
        user: currentUser,
        schoolIdentifier,
        branchId: filters.branchId || null,
        branchName: filters.branchId ? branchMap[filters.branchId] : null,
      });
    } catch (err) {
      toast.error(`Export failed: ${err?.message || 'Unknown error'}`);
    }
    setExporting(null);
    setExportProgress(null);
  };

  const handleExportAll = async () => {
    setExportAll(true);
    setExportProgress(0);
    try {
      const snapshot = {};
      let totalRecords = 0;
      for (const ds of DATASETS) {
        setExportProgress(totalRecords);
        // Paginated fetch per dataset — prevents memory exhaustion when
        // exporting all data types at once.
        let data = await fetchAllPaginated(
          base44.entities[ds.entity],
          {},
          '-created_date',
          500,
          (count) => setExportProgress(totalRecords + count)
        );
        data = applyFilters(data, ds.key);
        snapshot[ds.key] = enrichData(data);
        totalRecords += data.length;
      }
      snapshot._exported_at = new Date().toISOString();
      snapshot._school_identifier = schoolIdentifier;
      const ts = new Date().toISOString().split('T')[0];
      const filename = `school_full_backup_${ts}.json`;
      downloadJson(snapshot, filename);
      toast.success(`Full backup downloaded (${totalRecords} records)!`);

      await logImportExport({
        operationType: 'export',
        module: 'full_backup',
        recordsTotal: totalRecords,
        recordsExported: totalRecords,
        result: 'success',
        fileFormat: 'json',
        user: currentUser,
        schoolIdentifier,
      });
    } catch (err) {
      toast.error(`Backup failed: ${err?.message || 'Unknown error'}`);
    }
    setExportAll(false);
    setExportProgress(null);
  };

  const hasActiveFilters = filters.branchId || filters.sessionId || filters.classId;
  const clearFilters = () => setFilters({ branchId: '', sessionId: '', classId: '' });

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader title="Data Export & Backup"
        subtitle={
          <>
            Download copies of all school data for backup or migration
            {schoolIdentifier && <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded bg-muted font-mono">{schoolIdentifier}</span>}
          </>
        }
      />

      {/* Full backup */}
      <Card className="border-primary/20 bg-primary/5">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Database className="w-4 h-4 text-primary" /> Full System Backup
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Download a complete JSON snapshot of all data — students, staff, scores, fees, sessions, and more.
            Includes school identifier and branch information for multi-tenant traceability.
          </p>
          <Button onClick={handleExportAll} disabled={exportAll} className="w-full sm:w-auto">
            {exportAll ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{exportProgress != null ? `Exporting... ${exportProgress} records` : 'Preparing backup...'}</>
            ) : (
              <><Download className="w-4 h-4 mr-2" />Download Full Backup (JSON)</>
            )}
          </Button>
        </CardContent>
      </Card>

      {/* Per-class export */}
      <ClassExport />

      {/* ── Export Filters ─────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Filter className="w-4 h-4 text-primary" /> Export Filters
            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className="ml-auto text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                Clear all
              </button>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Branch filter */}
            {hasBranches && (
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1">
                  <Building2 className="w-3 h-3" /> Branch
                </Label>
                <Select
                  value={filters.branchId}
                  onValueChange={(v) => setFilters((f) => ({ ...f, branchId: v }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="All branches" />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.filter((b) => !b.is_default).map((b) => (
                      <SelectItem key={b.id} value={b.id}>{b.branch_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Session filter */}
            <div className="space-y-1.5">
              <Label className="text-xs">Academic Session</Label>
              <Select
                value={filters.sessionId}
                onValueChange={(v) => setFilters((f) => ({ ...f, sessionId: v }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="All sessions" />
                </SelectTrigger>
                <SelectContent>
                  {sessions.map((s) => (
                    <SelectItem key={s.id} value={s.name}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Class filter */}
            <div className="space-y-1.5">
              <Label className="text-xs">Class</Label>
              <Select
                value={filters.classId}
                onValueChange={(v) => setFilters((f) => ({ ...f, classId: v }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="All classes" />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{formatClassName(c)} ({c.section})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            Filters apply automatically to relevant datasets below. School identifier and branch name are included in every export.
          </p>
        </CardContent>
      </Card>

      {/* Per-dataset export */}
      <div>
        <h2 className="font-semibold text-sm text-foreground mb-3">Export Individual Datasets</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {DATASETS.map((ds) => {
            const hasFilterHint =
              (filters.branchId && BRANCH_DATASETS.has(ds.key)) ||
              (filters.sessionId && SESSION_DATASETS.has(ds.key)) ||
              (filters.classId && CLASS_DATASETS.has(ds.key));
            return (
              <div
                key={ds.key}
                className={`bg-card border rounded-xl p-4 flex items-center justify-between gap-3 ${
                  hasFilterHint ? 'border-primary/40 bg-primary/5' : 'border-border'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xl shrink-0">{ds.icon}</span>
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-foreground truncate">{ds.label}</p>
                    {hasFilterHint && (
                      <p className="text-xs text-primary flex items-center gap-0.5">
                        <Filter className="w-2.5 h-2.5" /> Filtered
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <Button size="sm" variant="outline" disabled={exporting === ds.key} onClick={() => handleExport(ds, 'json')}>
                    {exporting === ds.key ? <Loader2 className="w-3 h-3 animate-spin" /> : 'JSON'}
                  </Button>
                  <Button size="sm" variant="outline" disabled={exporting === ds.key} onClick={() => handleExport(ds, 'csv')}>
                    {exporting === ds.key ? <Loader2 className="w-3 h-3 animate-spin" /> : 'CSV'}
                  </Button>
                </div>
                {exporting === ds.key && exportProgress != null && (
                  <span className="text-xs text-muted-foreground ml-2">{exportProgress} records</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-muted/40 rounded-xl p-4 text-xs text-muted-foreground space-y-1">
        <p className="font-medium text-foreground">Note</p>
        <p>• JSON format preserves all fields including IDs and relationships.</p>
        <p>• CSV format is ideal for opening in Excel or Google Sheets.</p>
        <p>• Passwords and login credentials are NOT included in exports for security.</p>
        <p>• Every export includes the school identifier and branch name for multi-tenant traceability.</p>
        <p>• Every export is logged for audit purposes.</p>
      </div>
    </div>
  );
}