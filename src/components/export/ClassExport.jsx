import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { useBranches } from '@/hooks/useBranches';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { useSubscriptionLimits } from '@/hooks/useSubscriptionLimits';
import { logImportExport } from '@/lib/csvUtils';
import { fetchAllPaginated } from '@/lib/paginatedExport';
import { formatClassName } from '@/lib/classUtils';

function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadCsv(rows, filename) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const lines = [keys.join(','), ...rows.map(r => keys.map(k => {
    const val = r[k] == null ? '' : String(r[k]);
    return val.includes(',') || val.includes('"') ? `"${val.replace(/"/g, '""')}"` : val;
  }).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ClassExport() {
  const [classId, setClassId] = useState('');
  const [exporting, setExporting] = useState(null);
  const [progress, setProgress] = useState(null);

  const { branches } = useBranches();
  const { currentUser } = useSchoolAuth();
  const { adminUser } = useSubscriptionLimits();
  const schoolIdentifier = adminUser?.school_identifier || '';

  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list('name', 200), staleTime: 0 });

  const selectedClass = classes.find((c) => c.id === classId);

  const branchMap = useMemo(() => {
    const map = {};
    branches.forEach((b) => { map[b.id] = b.branch_name; });
    return map;
  }, [branches]);

  const handleExportStudents = async (format) => {
    if (!classId) { toast.error('Select a class first'); return; }
    setExporting(`students-${format}`);
    setProgress(0);
    const rawStudents = await fetchAllPaginated(
      base44.entities.Student,
      { class_id: classId },
      '-created_date',
      500,
      (count) => setProgress(count)
    );
    if (rawStudents.length === 0) { toast.error('No students found in this class'); setExporting(null); setProgress(null); return; }
    const students = rawStudents.map((s) => ({
      ...s,
      school_identifier: schoolIdentifier,
      branch_name: s.branch_id ? branchMap[s.branch_id] || '' : '',
    }));
    const ts = new Date().toISOString().split('T')[0];
    const filename = `students_${formatClassName(selectedClass).replace(/\s+/g, '_')}_${ts}.${format}`;
    if (format === 'json') downloadJson(students, filename);
    else downloadCsv(students, filename);
    toast.success(`Students in ${formatClassName(selectedClass)} exported as ${format.toUpperCase()}`);
    await logImportExport({
      operationType: 'export',
      module: 'students',
      recordsTotal: students.length,
      recordsExported: students.length,
      result: 'success',
      filtersApplied: { class: classId },
      fileFormat: format,
      user: currentUser,
      schoolIdentifier,
    });
    setExporting(null);
    setProgress(null);
  };

  const handleExportPayments = async (format) => {
    if (!classId) { toast.error('Select a class first'); return; }
    setExporting(`payments-${format}`);
    setProgress(0);
    const students = await base44.entities.Student.filter({ class_id: classId });
    const studentIds = new Set(students.map(s => s.id));
    const studentMap = Object.fromEntries(students.map(s => [s.id, s]));
    // Paginated fetch for payments — prevents loading all payments into
    // memory at once for schools with thousands of payment records.
    const allPayments = await fetchAllPaginated(
      base44.entities.Payment,
      {},
      '-created_date',
      500,
      (count) => setProgress(count)
    );
    const classPayments = allPayments
      .filter(p => studentIds.has(p.student_id))
      .map(p => ({
        student_name: studentMap[p.student_id]?.full_name || '',
        admission_number: studentMap[p.student_id]?.admission_number || '',
        ...p,
      }));
    if (classPayments.length === 0) { toast.error('No payment records found for this class'); setExporting(null); setProgress(null); return; }
    const enrichedPayments = classPayments.map((p) => ({
      ...p,
      school_identifier: schoolIdentifier,
    }));
    const ts = new Date().toISOString().split('T')[0];
    const filename = `payments_${formatClassName(selectedClass).replace(/\s+/g, '_')}_${ts}.${format}`;
    if (format === 'json') downloadJson(enrichedPayments, filename);
    else downloadCsv(enrichedPayments, filename);
    toast.success(`Payments for ${formatClassName(selectedClass)} exported as ${format.toUpperCase()}`);
    await logImportExport({
      operationType: 'export',
      module: 'payments',
      recordsTotal: enrichedPayments.length,
      recordsExported: enrichedPayments.length,
      result: 'success',
      filtersApplied: { class: classId },
      fileFormat: format,
      user: currentUser,
      schoolIdentifier,
    });
    setExporting(null);
    setProgress(null);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Layers className="w-4 h-4 text-primary" /> Export by Class
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">Pick a class and download just its students or its fee/payment records.</p>
        <div className="space-y-2">
          <Label>Class</Label>
          <Select value={classId} onValueChange={setClassId}>
            <SelectTrigger className="w-full sm:w-72"><SelectValue placeholder="Select a class" /></SelectTrigger>
            <SelectContent>
              {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)} ({c.section})</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="bg-muted/30 rounded-lg p-3 flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">Students</p>
            <div className="flex gap-1">
              <Button size="sm" variant="outline" disabled={!classId || exporting === 'students-json'} onClick={() => handleExportStudents('json')}>
                {exporting === 'students-json' ? <Loader2 className="w-3 h-3 animate-spin" /> : 'JSON'}
              </Button>
              <Button size="sm" variant="outline" disabled={!classId || exporting === 'students-csv'} onClick={() => handleExportStudents('csv')}>
                {exporting === 'students-csv' ? <Loader2 className="w-3 h-3 animate-spin" /> : 'CSV'}
              </Button>
            </div>
          </div>
          <div className="bg-muted/30 rounded-lg p-3 flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">Fees / Payments</p>
            <div className="flex gap-1">
              <Button size="sm" variant="outline" disabled={!classId || exporting === 'payments-json'} onClick={() => handleExportPayments('json')}>
                {exporting === 'payments-json' ? <Loader2 className="w-3 h-3 animate-spin" /> : 'JSON'}
              </Button>
              <Button size="sm" variant="outline" disabled={!classId || exporting === 'payments-csv'} onClick={() => handleExportPayments('csv')}>
                {exporting === 'payments-csv' ? <Loader2 className="w-3 h-3 animate-spin" /> : 'CSV'}
              </Button>
            </div>
          </div>
        </div>

        {exporting && progress !== null && (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin" />
            Fetching records… {progress} loaded
          </p>
        )}
        </CardContent>
        </Card>
        );
        }