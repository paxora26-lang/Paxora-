import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useQueryClient, useMutation, keepPreviousData } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { deleteLoginRecords } from '@/lib/loginRecordCleanup';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { GraduationCap, Plus, Download, Loader2, Trash2, FileSpreadsheet, CheckSquare } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Paginator from '@/components/ui/Pagination';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerFooter } from '@/components/ui/drawer';
import { AppSearchFilterBar } from '@/components/mobile';
import StudentCsvImport from '@/components/students/StudentCsvImport';
import StudentTableSkeleton from '@/components/students/StudentTableSkeleton';
import StudentRowActions from '@/components/students/StudentRowActions';
import StudentEditDialog from '@/components/students/StudentEditDialog';
import { downloadCsv } from '@/lib/csvExport';
import { invalidateStudents } from '@/lib/cacheInvalidation';
import { formatClassName, sortClasses } from '@/lib/classUtils';
import { useBranches } from '@/hooks/useBranches';
import {
  bulkDeleteStudents, graduateStudents,
  buildAcademicResultRows, buildStudentInfoRows,
  ACADEMIC_RESULT_HEADERS, STUDENT_INFO_HEADERS,
} from '@/lib/studentLifecycle';
import { useSessions } from '@/hooks/useSessions';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';

const PER_PAGE = 20;

export default function ManageStudents() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const [search, setSearch] = useState('');
  const [filterClass, setFilterClass] = useState('all');
  const [filterBranch, setFilterBranch] = useState('all');
  const [filterStatus, setFilterStatus] = useState('active');
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [editStudent, setEditStudent] = useState(null);
  const [pendingId, setPendingId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [exportingAcademic, setExportingAcademic] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkGraduateOpen, setBulkGraduateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [bulkProcessing, setBulkProcessing] = useState(false);

  const { activeSessionName } = useSessions();
  const { settings: schoolSettings } = useSchoolSettings(currentUser);
  const debouncedSearch = useDebouncedValue(search, 350);

  // Reset to page 1 whenever the actual (debounced) search or filters change
  useEffect(() => { setPage(1); }, [debouncedSearch, filterClass, filterBranch, filterStatus]);

  const { data: pageData, isLoading, isFetching } = useQuery({
    queryKey: ['students-paginated', currentUser?.school_id || 'none', page, debouncedSearch, filterClass, filterBranch, filterStatus],
    queryFn: async () => {
      /** @type {import('@/types/base44').EntityFilter} */
      const filter = {};
      if (filterClass !== 'all') filter.class_id = filterClass;
      if (filterBranch !== 'all') filter.branch_id = filterBranch;
      const orFilters = [];
      if (filterStatus === 'active') {
        orFilters.push('or(enrollment_status.is.null,enrollment_status.eq.active)');
      } else if (filterStatus !== 'all') {
        filter.enrollment_status = filterStatus;
      }

      const paged = await base44.entities.Student.listPaginated({
        filter,
        orFilters,
        sort: '-created_date',
        page,
        perPage: PER_PAGE,
        search: debouncedSearch,
        searchFields: ['full_name', 'admission_number'],
      });

      const userIds = paged.records.map(s => s.user_id).filter(Boolean);
      const userStatusMap = {};
      if (userIds.length > 0) {
        const users = await base44.entities.SchoolUser.filter({ id: { $in: userIds } });
        for (const u of users) userStatusMap[u.id] = u.account_status || 'active';
      }

      return {
        ...paged,
        records: paged.records.map(s => ({
          ...s,
          user_account_status: userStatusMap[s.user_id] || 'active',
        })),
      };
    },
    enabled: !!currentUser,
    placeholderData: keepPreviousData,
  });

  /** @type {import('@/types/base44').EntityRecord[]} */
  const students = pageData?.records || [];
  const total = pageData?.total ?? 0;

  // ── Bulk selection helpers ──
  const visibleIds = useMemo(() => students.map(s => s.id), [students]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedIds.has(id));
  const toggleAllVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allVisibleSelected) visibleIds.forEach(id => next.delete(id));
      else visibleIds.forEach(id => next.add(id));
      return next;
    });
  };
  const toggleOne = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };
  const clearSelection = () => setSelectedIds(new Set());
  const selectedStudents = useMemo(
    () => students.filter(s => selectedIds.has(s.id)),
    [students, selectedIds]
  );

  // Classes + departments for dropdowns and edit dialog (bounded, cached globally)
  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list('name', 200) });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list('name', 50) });

  const classMap = useMemo(() => Object.fromEntries(classes.map(c => [c.id, c])), [classes]);
  const deptMap = useMemo(() => Object.fromEntries(departments.map(d => [d.id, d])), [departments]);

  const { hasBranches, activeBranches } = useBranches();
  const branchFilteredClasses = sortClasses(hasBranches && filterBranch !== 'all'
    ? classes.filter(c => c.branch_id === filterBranch)
    : classes);

  // Fetch the SchoolUser on demand only when editing — not all users upfront
  const { data: editLoginUser } = useQuery({
    queryKey: ['school-user', editStudent?.user_id],
    queryFn: () => base44.entities.SchoolUser.get(editStudent.user_id),
    enabled: !!editStudent?.user_id,
  });

  // ── Optimistic mutations — UI updates instantly, rolls back on error ──
  const deleteStudentMutation = useMutation({
    mutationFn: /** @param {Record<string, any>} student */ async (student) => {
      await base44.entities.Student.delete(student.id);
      if (student.user_id) {
        await base44.entities.SchoolUser.delete(student.user_id);
        await deleteLoginRecords(student.admission_number?.toLowerCase());
      }
    },
    onMutate: async (student) => {
      await queryClient.cancelQueries({ queryKey: ['students-paginated'] });
      const snapshots = queryClient.getQueriesData({ queryKey: ['students-paginated'] });
      queryClient.setQueriesData({ queryKey: ['students-paginated'] }, (old) =>
        old ? { ...old, records: (old.records || []).filter((s) => s.id !== student.id), total: Math.max(0, (old.total || 1) - 1) } : old
      );
      return { snapshots };
    },
    onError: (_e, _student, ctx) => {
      if (ctx?.snapshots) ctx.snapshots.forEach(([k, d]) => queryClient.setQueryData(k, d));
      toast.error('Could not delete student');
    },
    onSuccess: () => {
      toast.success('Student deleted');
      invalidateStudents(queryClient);
    },
  });

  const toggleAccountStatusMutation = useMutation({
    mutationFn: /** @param {{ student: Record<string, any>, status: string }} vars */ async ({ student, status }) => {
      await base44.entities.SchoolUser.update(student.user_id, { account_status: status });
      try {
        const loginId = student.admission_number?.toLowerCase();
        if (loginId) {
          const creds = await base44.entities.LoginCredential.filter({ login_id: loginId });
          for (const c of creds) await base44.entities.LoginCredential.update(c.id, { account_status: status });
          const indices = await base44.entities.LoginIndex.filter({ login_id: loginId });
          for (const i of indices) await base44.entities.LoginIndex.update(i.id, { account_status: status });
        }
      } catch {}
    },
    onMutate: async ({ student, status }) => {
      await queryClient.cancelQueries({ queryKey: ['students-paginated'] });
      const snapshots = queryClient.getQueriesData({ queryKey: ['students-paginated'] });
      queryClient.setQueriesData({ queryKey: ['students-paginated'] }, (old) =>
        old ? { ...old, records: (old.records || []).map((s) => (s.id === student.id ? { ...s, user_account_status: status } : s)) } : old
      );
      return { snapshots };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.snapshots) ctx.snapshots.forEach(([k, d]) => queryClient.setQueryData(k, d));
      toast.error('Could not update account');
    },
    onSuccess: (_d, { status }) => {
      toast.success(`Account ${status}`);
      invalidateStudents(queryClient);
    },
  });

  const bulkGraduateMutation = useMutation({
    mutationFn: /** @param {{ students: any[] }} vars */ async ({ students }) => {
      await graduateStudents(students, activeSessionName, currentUser, currentUser?.school_identifier);
      return students;
    },
    onMutate: async ({ students }) => {
      await queryClient.cancelQueries({ queryKey: ['students-paginated'] });
      const snapshots = queryClient.getQueriesData({ queryKey: ['students-paginated'] });
      const ids = new Set(students.map((s) => s.id));
      queryClient.setQueriesData({ queryKey: ['students-paginated'] }, (old) =>
        old ? { ...old, records: (old.records || []).map((s) => (ids.has(s.id) ? { ...s, enrollment_status: 'graduated', graduated_session: activeSessionName } : s)) } : old
      );
      return { snapshots };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.snapshots) ctx.snapshots.forEach(([k, d]) => queryClient.setQueryData(k, d));
      toast.error('Could not graduate students');
    },
    onSuccess: (_d, { students }) => {
      toast.success(`${students.length} student(s) marked as Graduated`);
      clearSelection();
      invalidateStudents(queryClient);
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: /** @param {{ students: any[] }} vars */ async ({ students }) => bulkDeleteStudents(students, currentUser, currentUser?.school_identifier),
    onMutate: async ({ students }) => {
      await queryClient.cancelQueries({ queryKey: ['students-paginated'] });
      const snapshots = queryClient.getQueriesData({ queryKey: ['students-paginated'] });
      const ids = new Set(students.map((s) => s.id));
      queryClient.setQueriesData({ queryKey: ['students-paginated'] }, (old) =>
        old ? { ...old, records: (old.records || []).filter((s) => !ids.has(s.id)), total: Math.max(0, (old.total || 0) - ids.size) } : old
      );
      return { snapshots };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.snapshots) ctx.snapshots.forEach(([k, d]) => queryClient.setQueryData(k, d));
      toast.error('Bulk delete failed');
    },
    onSuccess: ({ deleted, failed }) => {
      if (failed.length > 0) toast.error(`${deleted} deleted, ${failed.length} failed`);
      else toast.success(`${deleted} student(s) permanently deleted`);
      clearSelection();
      setBulkDeleteOpen(false);
      invalidateStudents(queryClient);
    },
  });

  const handleAccountStatus = (student, status) => {
    setPendingId(student.id);
    toggleAccountStatusMutation.mutateAsync({ student, status }).catch(() => {}).finally(() => setPendingId(null));
  };

  const handleDelete = (student) => {
    setDeleteTarget(student);
  };

  const confirmSingleDelete = () => {
    const student = deleteTarget;
    if (!student) return;
    setDeleteTarget(null);
    setPendingId(student.id);
    deleteStudentMutation.mutateAsync(student).catch(() => {}).finally(() => setPendingId(null));
  };

  const handleSaved = () => {
    invalidateStudents(queryClient);
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      // Direct entity API — no backend function, works during credit exhaustion.
      const allExportStudents = await base44.entities.Student.filter({}, '-created_date', 5000);
      const rows = allExportStudents.map(s => ({
        full_name: s.full_name || '',
        admission_number: s.admission_number || '',
        section: s.section || '',
        class_name: classMap[s.class_id]
          ? (classMap[s.class_id].section_letter ? `${classMap[s.class_id].name} ${classMap[s.class_id].section_letter}` : classMap[s.class_id].name)
          : '',
        department: s.department_id ? (deptMap[s.department_id]?.name || '') : '',
        email: s.email || '',
      }));
      const headers = ['full_name', 'admission_number', 'section', 'class_name', 'department', 'email'];
      downloadCsv('students.csv', headers, rows);
      toast.success(`Exported ${rows.length} students`);
    } catch (e) {
      toast.error('Could not export students');
    } finally {
      setExporting(false);
    }
  };

  // Export academic results (scores + grades) for selected students (or current page).
  const handleExportAcademic = async () => {
    const targets = selectedStudents.length > 0 ? selectedStudents : students;
    if (targets.length === 0) { toast.error('No students to export'); return; }
    setExportingAcademic(true);
    try {
      const ids = targets.map(s => s.id);
      const scores = await base44.entities.Score.filter({ student_id: { $in: ids } });
      const subjects = await base44.entities.Subject.list();
      const rows = buildAcademicResultRows(targets, scores, subjects, schoolSettings, classMap, deptMap);
      downloadCsv('academic_results.csv', ACADEMIC_RESULT_HEADERS, rows);
      toast.success(`Exported academic results for ${targets.length} students`);
    } catch (e) {
      toast.error('Could not export academic data');
    } finally {
      setExportingAcademic(false);
    }
  };

  // Export student information CSV for selected students (or current page).
  const handleExportSelectedInfo = () => {
    const targets = selectedStudents.length > 0 ? selectedStudents : students;
    if (targets.length === 0) { toast.error('No students to export'); return; }
    const rows = buildStudentInfoRows(targets, classMap, deptMap);
    downloadCsv('students_info.csv', STUDENT_INFO_HEADERS, rows);
    toast.success(`Exported ${rows.length} student records`);
  };

  // Bulk graduate selected students (soft status change — history preserved).
  const handleBulkGraduate = () => {
    if (selectedStudents.length === 0) return;
    setBulkGraduateOpen(true);
  };

  const confirmBulkGraduate = () => {
    setBulkGraduateOpen(false);
    setBulkProcessing(true);
    bulkGraduateMutation.mutateAsync({ students: selectedStudents }).catch(() => {}).finally(() => setBulkProcessing(false));
  };

  // Bulk delete — opens confirmation dialog, then permanently removes students
  // and their related records (scores, attendance, payments, auth, login).
  const handleBulkDelete = () => {
    setBulkProcessing(true);
    bulkDeleteMutation.mutateAsync({ students: selectedStudents }).catch(() => {}).finally(() => setBulkProcessing(false));
  };

  const activeFilterCount =
    (filterBranch !== 'all' ? 1 : 0) +
    (filterClass !== 'all' ? 1 : 0) +
    (filterStatus !== 'active' ? 1 : 0);

  return (
    <div className="page-container">
      <PageHeader
        title="Manage Students"
        subtitle={`${total} students registered`}
        actions={
          <div className="flex gap-2 flex-wrap w-full lg:w-auto">
            <StudentCsvImport
              classes={classes}
              departments={departments}
              onDone={() => invalidateStudents(queryClient)}
            />
            <Button variant="outline" onClick={handleExportCsv} disabled={exporting || total === 0} className="rounded-full">
              {exporting ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Download className="w-4 h-4 mr-1" />}Export CSV
            </Button>
            <Button asChild className="rounded-full bg-slate-900 text-white dark:bg-primary">
              <Link to="/admin/add-student"><Plus className="w-4 h-4 mr-1" />Add Student</Link>
            </Button>
          </div>
        }
      />

      {/* Mobile App Search + Filter Trigger / Desktop Filter Bar */}
      <div className="space-y-3">
        <div className="lg:hidden">
          <AppSearchFilterBar
            value={search}
            onChange={setSearch}
            placeholder="Search name or admission no..."
            onFilterClick={() => setFilterDrawerOpen(true)}
            activeFilterCount={activeFilterCount}
            filterLabel="Filter students"
          />
        </div>

        <div className="hidden lg:flex items-center gap-2.5 flex-wrap">
          <div className="flex-1 min-w-[240px]">
            <AppSearchFilterBar
              value={search}
              onChange={setSearch}
              placeholder="Search name or admission no..."
            />
          </div>
          {hasBranches && (
            <Select value={filterBranch} onValueChange={v => { setFilterBranch(v); setFilterClass('all'); }}>
              <SelectTrigger className="w-40 rounded-full"><SelectValue placeholder="All Branches" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Branches</SelectItem>
                {activeBranches.map(b => <SelectItem key={b.id} value={b.id}>{b.branch_name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Select value={filterClass} onValueChange={v => setFilterClass(v)}>
            <SelectTrigger className="w-40 rounded-full"><SelectValue placeholder="All Classes" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Classes</SelectItem>
              {branchFilteredClasses.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={filterStatus} onValueChange={v => { setFilterStatus(v); clearSelection(); }}>
            <SelectTrigger className="w-36 rounded-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="graduated">Graduated</SelectItem>
              <SelectItem value="archived">Archived</SelectItem>
              <SelectItem value="all">All Statuses</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Mobile Filter Bottom Sheet */}
      <Drawer open={filterDrawerOpen} onOpenChange={setFilterDrawerOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Filter Students</DrawerTitle>
          </DrawerHeader>
          <div className="px-4 pb-4 space-y-4">
            {hasBranches && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Branch</p>
                <Select value={filterBranch} onValueChange={v => { setFilterBranch(v); setFilterClass('all'); }}>
                  <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="All Branches" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Branches</SelectItem>
                    {activeBranches.map(b => <SelectItem key={b.id} value={b.id}>{b.branch_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Class</p>
              <Select value={filterClass} onValueChange={v => setFilterClass(v)}>
                <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="All Classes" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Classes</SelectItem>
                  {branchFilteredClasses.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Enrollment Status</p>
              <Select value={filterStatus} onValueChange={v => { setFilterStatus(v); clearSelection(); }}>
                <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="graduated">Graduated</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                  <SelectItem value="all">All Statuses</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DrawerFooter>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1 rounded-full"
                onClick={() => { setFilterBranch('all'); setFilterClass('all'); setFilterStatus('active'); clearSelection(); }}
              >
                Reset
              </Button>
              <Button type="button" className="flex-1 rounded-full" onClick={() => setFilterDrawerOpen(false)}>
                Apply
              </Button>
            </div>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {/* Bulk action bar — appears when students are selected */}
      {selectedIds.size > 0 && (
        <div className="flex items-center justify-between gap-3 flex-wrap bg-primary/5 border border-primary/20 rounded-xl p-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <CheckSquare className="w-4 h-4 text-primary" />
            {selectedIds.size} student(s) selected
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={clearSelection}>Clear</Button>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" size="sm" onClick={handleExportSelectedInfo} disabled={bulkProcessing}>
              <Download className="w-4 h-4 mr-1" />Info CSV
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportAcademic} disabled={exportingAcademic || bulkProcessing}>
              {exportingAcademic ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <FileSpreadsheet className="w-4 h-4 mr-1" />}Academic CSV
            </Button>
            <Button variant="outline" size="sm" onClick={handleBulkGraduate} disabled={bulkProcessing}>
              <GraduationCap className="w-4 h-4 mr-1" />Graduate
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setBulkDeleteOpen(true)} disabled={bulkProcessing}>
              <Trash2 className="w-4 h-4 mr-1" />Delete
            </Button>
          </div>
        </div>
      )}

      <div className="card !p-0 overflow-hidden">
        {isLoading ? (
          <StudentTableSkeleton />
        ) : students.length === 0 ? (
          <EmptyState icon={GraduationCap} title="No students found" message="Add students or import a CSV to get started." />
        ) : (
          <><div className="overflow-x-auto relative">
            {isFetching && (
              <div className="absolute top-2 right-2 z-10">
                <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
              </div>
            )}
            <Table responsive>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox checked={allVisibleSelected} onCheckedChange={toggleAllVisible} aria-label="Select all" />
                  </TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Admission No.</TableHead>
                  <TableHead>Gmail</TableHead>
                  <TableHead>Section</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {students.map(s => {
                  const acctStatus = s.user_account_status || 'active';
                  return (
                  <TableRow key={s.id} className={pendingId === s.id ? 'opacity-50' : ''}>
                    <TableCell data-label="Select">
                      <Checkbox checked={selectedIds.has(s.id)} onCheckedChange={() => toggleOne(s.id)} aria-label={`Select ${s.full_name}`} />
                    </TableCell>
                    <TableCell data-label="Name" className="font-medium">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-muted overflow-hidden shrink-0 border border-border">
                          {s.passport_url
                            ? <img src={s.passport_url} alt="" className="w-full h-full object-cover" />
                            : <div className="w-full h-full flex items-center justify-center text-xs font-bold text-muted-foreground">{s.full_name?.charAt(0)?.toUpperCase()}</div>}
                        </div>
                        <div>{s.full_name}</div>
                      </div>
                      {acctStatus !== 'active' && (
                        <span className={`mt-0.5 ${acctStatus === 'suspended' ? 'badge-warning' : 'badge-error'}`}>
                          {acctStatus}
                        </span>
                      )}
                      {(s.enrollment_status === 'graduated' || s.enrollment_status === 'archived') && (
                        <span className={`mt-0.5 ${s.enrollment_status === 'graduated' ? 'badge-success' : 'badge-neutral'}`}>
                          {s.enrollment_status}
                        </span>
                      )}
                    </TableCell>
                    <TableCell data-label="Admission No."><Badge variant="secondary">{s.admission_number}</Badge></TableCell>
                    <TableCell data-label="Gmail" className="whitespace-nowrap">{s.gmail || '—'}</TableCell>
                    <TableCell data-label="Section">{s.section}</TableCell>
                    <TableCell data-label="Class">{formatClassName(classMap[s.class_id]) || '—'}</TableCell>
                    <TableCell data-label="Department">{s.department_id ? (deptMap[s.department_id]?.name || '—') : '—'}</TableCell>
                    <TableCell data-label="Actions" className="text-right">
                      <StudentRowActions
                        accountStatus={acctStatus}
                        busy={pendingId === s.id}
                        onEdit={() => setEditStudent({ ...s })}
                        onStatus={(status) => handleAccountStatus(s, status)}
                        onDelete={() => handleDelete(s)}
                      />
                    </TableCell>
                  </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <div className="px-4 pb-4">
            <Paginator total={total} page={page} perPage={PER_PAGE} onPage={setPage} />
          </div></>
        )}
      </div>

      <StudentEditDialog
        student={editStudent}
        loginUser={editLoginUser}
        classes={classes}
        departments={departments}
        open={!!editStudent}
        onClose={() => setEditStudent(null)}
        onSaved={handleSaved}
      />

      {/* Bulk delete confirmation */}
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Permanently delete {selectedIds.size} student(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. It will permanently remove the selected students
              and their associated academic records (scores, attendance, payments, login
              credentials). Consider exporting a backup first. Graduated/archived students
              retain their history — use that instead if you only need to remove them from
              the active list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkProcessing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              disabled={bulkProcessing}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {bulkProcessing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              Delete {selectedIds.size} student(s)
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Single student delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.full_name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. Their student profile and login account will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmSingleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk graduate confirmation */}
      <AlertDialog open={bulkGraduateOpen} onOpenChange={setBulkGraduateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark {selectedStudents.length} student(s) as Graduated?</AlertDialogTitle>
            <AlertDialogDescription>
              Their academic history will be preserved and they will be moved out of the active student list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkProcessing}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmBulkGraduate} disabled={bulkProcessing}>
              Mark Graduated
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}