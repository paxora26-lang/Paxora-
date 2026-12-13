import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { deleteLoginRecords } from '@/lib/loginRecordCleanup';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Users, Pencil, Trash2, Plus, Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Paginator from '@/components/ui/Pagination';
import { AppSearchFilterBar } from '@/components/mobile';
import StaffCsvImport from '@/components/staff/StaffCsvImport';
import { downloadCsv } from '@/lib/csvExport';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';
import { splitLoginId, generateDomain } from '@/lib/loginDomain';
import { invalidateStaff } from '@/lib/cacheInvalidation';
import { listAll } from '@/lib/entityPagination';
import { formatClassName, sortClasses } from '@/lib/classUtils';
import { useBranches } from '@/hooks/useBranches';
import { supabaseRead } from '@/lib/supabaseClientRead';

const PER_PAGE = 20;

export default function ManageStaff() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const { planUser } = useSchoolPlan();
  const schoolIdentifier = planUser?.school_identifier || '';
  const [search, setSearch] = useState('');
  const [filterBranch, setFilterBranch] = useState('all');
  const [page, setPage] = useState(1);
  const [editStaff, setEditStaff] = useState(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pendingId, setPendingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const debouncedSearch = useDebouncedValue(search, 350);
  useEffect(() => { setPage(1); }, [debouncedSearch, filterBranch]);

  const { data: pageData, isLoading, isFetching } = useQuery({
    queryKey: ['staff-paginated', currentUser?.school_id || 'none', page, debouncedSearch, filterBranch],
    queryFn: async () => {
      const filter = filterBranch !== 'all' ? { branch_id: filterBranch } : {};
      const paged = await base44.entities.StaffMember.listPaginated({
        filter,
        sort: '-created_date',
        page,
        perPage: PER_PAGE,
        search: debouncedSearch,
        searchFields: ['full_name', 'email'],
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

  // Departments + classes for dropdowns (bounded, cached)
  const { data: departments = [] } = useQuery({ queryKey: ['departments', currentUser?.school_id || 'none'], queryFn: () => base44.entities.Department.list('name', 100) });
  const { data: classes = [] } = useQuery({ queryKey: ['classes', currentUser?.school_id || 'none'], queryFn: () => base44.entities.Class.list('name', 200) });

  const deptMap = useMemo(() => Object.fromEntries(departments.map(d => [d.id, d.name])), [departments]);
  const classTeacherMap = useMemo(() => Object.fromEntries(classes.filter(c => c.class_teacher_id).map(c => [c.class_teacher_id, c])), [classes]);

  const { hasBranches, activeBranches } = useBranches();

  const total = pageData?.total ?? 0;
  /** @type {import('@/types/base44').EntityRecord[]} */
  const staff = useMemo(() => (pageData?.records || []).map(/** @param {import('@/types/base44').EntityRecord} s */ (s) => ({
    ...s,
    department_name: s.department_id ? (deptMap[s.department_id] || '—') : '—',
    assigned_class_name: classTeacherMap[s.id] ? formatClassName(classTeacherMap[s.id]) : '—',
  })), [pageData?.records, deptMap, classTeacherMap]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const allExportStaff = await listAll(base44.entities.StaffMember, '-created_date');
      const allClasses = await listAll(base44.entities.Class, 'name');
      const classTeacherMap = {};
      for (const c of allClasses) if (c.class_teacher_id) classTeacherMap[c.class_teacher_id] = c;
      const rows = allExportStaff.map(s => ({
        full_name: s.full_name || '',
        email: s.email || '',
        department: s.department_id ? (deptMap[s.department_id] || '') : '',
        assigned_class: classTeacherMap[s.id] ? formatClassName(classTeacherMap[s.id]) : '',
      }));
      const headers = ['full_name', 'email', 'department', 'assigned_class'];
      downloadCsv('staff.csv', headers, rows);
      toast.success(`Exported ${rows.length} staff`);
    } catch (e) {
      toast.error('Could not export staff');
    } finally {
      setExporting(false);
    }
  };

  const confirmDelete = async () => {
    const member = deleteTarget;
    if (!member) return;
    setDeleteTarget(null);
    setPendingId(member.id);
    try {
      await base44.entities.StaffMember.delete(member.id);
      if (member.user_id) {
        await base44.entities.SchoolUser.delete(member.user_id);
        await deleteLoginRecords(member.email?.toLowerCase());
      }
      invalidateStaff(queryClient);
      toast.success('Staff deleted');
    } catch (err) {
      toast.error(err?.message || 'Could not delete staff');
    } finally {
      setPendingId(null);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const combinedEmail = (editStaff._username || '') + (editStaff._domain || generateDomain(schoolIdentifier));
      // If the login email changed, check uniqueness and sync LoginCredential +
      // LoginIndex so the client-side login fallback (used during credit
      // exhaustion) also sees the new email — matches ManageParents pattern.
      if (combinedEmail && combinedEmail !== editStaff.email && editStaff.user_id) {
        const newLogin = combinedEmail.toLowerCase();
        const conflicts = await base44.entities.SchoolUser.filter({ login_id: { $in: [newLogin, combinedEmail] } });
        const conflict = conflicts?.find(c => c.id !== editStaff.user_id);
        if (conflict) throw new Error('This email is already in use');
      }
      await base44.entities.StaffMember.update(editStaff.id, {
        full_name: editStaff.full_name,
        email: combinedEmail,
        gmail: editStaff.gmail || '',
        department_id: editStaff.department_id || null,
      });
      if (editStaff.user_id) {
        await base44.entities.SchoolUser.update(editStaff.user_id, {
          login_id: combinedEmail.toLowerCase(),
          full_name: editStaff.full_name,
        });
        if (combinedEmail !== editStaff.email) {
          const oldLogin = editStaff.email?.toLowerCase();
          const newLogin = combinedEmail.toLowerCase();
          if (oldLogin) {
            try {
              const creds = await base44.entities.LoginCredential.filter({ login_id: oldLogin });
              for (const c of creds) await base44.entities.LoginCredential.update(c.id, { login_id: newLogin });
              const indices = await base44.entities.LoginIndex.filter({ login_id: oldLogin });
              for (const i of indices) await base44.entities.LoginIndex.update(i.id, { login_id: newLogin });
            } catch { /* non-blocking */ }
          }
        }
      }
      const assignedClassId = editStaff.assigned_class_id || 'none';
      // Use supabaseRead to find ALL existing assignments across branches —
      // the data proxy injects branch_id which would miss assignments in
      // other branches, leaving stale class_teacher_id values in Supabase.
      const assignedClasses = await supabaseRead('Class', {
        filter: { class_teacher_id: editStaff.id },
        schoolId: currentUser?.school_id,
      });
      for (const c of assignedClasses) {
        if (c.id !== assignedClassId) await base44.entities.Class.update(c.id, { class_teacher_id: '' });
      }
      if (assignedClassId !== 'none') {
        await base44.entities.Class.update(assignedClassId, { class_teacher_id: editStaff.id });
      }
      invalidateStaff(queryClient);
      toast.success('Staff updated successfully');
      setEditStaff(null);
    } catch (err) {
      toast.error('Failed to save: ' + (err?.message || 'Unknown error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-container">
      <PageHeader title="Manage Staff" subtitle={`${total} staff members`}
        actions={
          <div className="flex flex-wrap gap-2">
            <StaffCsvImport
              departments={departments}
              classes={classes}
              onDone={() => invalidateStaff(queryClient)}
            />
            <Button variant="outline" onClick={handleExportCsv} disabled={exporting || total === 0} className="rounded-full">
              {exporting ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Download className="w-4 h-4 mr-1" />}Export CSV
            </Button>
            <Button asChild className="rounded-full bg-slate-900 text-white dark:bg-primary">
              <Link to="/admin/add-staff"><Plus className="w-4 h-4 mr-1" />Add Staff</Link>
            </Button>
          </div>
        }
      />

      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="flex-1 min-w-0">
          <AppSearchFilterBar
            value={search}
            onChange={setSearch}
            placeholder="Search staff by name or email..."
          />
        </div>
        {hasBranches && (
          <Select value={filterBranch} onValueChange={v => setFilterBranch(v)}>
            <SelectTrigger className="w-full sm:w-44 h-11 rounded-full"><SelectValue placeholder="All Branches" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Branches</SelectItem>
              {activeBranches.map(b => <SelectItem key={b.id} value={b.id}>{b.branch_name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="card !p-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
          <p className="text-sm font-semibold text-foreground">Staff Directory</p>
          <Button asChild size="sm"><Link to="/admin/add-staff"><Plus className="w-4 h-4 mr-1" />Add Staff</Link></Button>
        </div>
        {isLoading ? (
          <div className="p-8 text-center text-muted-foreground">Loading...</div>
        ) : staff.length === 0 ? (
          <EmptyState icon={Users} title="No staff found" message="Add staff members or import a CSV to get started." />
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
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Gmail</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Assigned Class</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.map(s => (
                  <TableRow key={s.id} className={pendingId === s.id ? 'opacity-50' : ''}>
                    <TableCell data-label="Name" className="font-medium whitespace-nowrap">
                      {s.full_name}
                      {s.user_account_status && s.user_account_status !== 'active' && (
                        <span className={`ml-2 ${s.user_account_status === 'suspended' ? 'badge-warning' : 'badge-error'}`}>
                          {s.user_account_status}
                        </span>
                      )}
                    </TableCell>
                    <TableCell data-label="Email" className="whitespace-nowrap">{s.email}</TableCell>
                    <TableCell data-label="Gmail" className="whitespace-nowrap">{s.gmail || '—'}</TableCell>
                    <TableCell data-label="Department">{s.department_name || '—'}</TableCell>
                    <TableCell data-label="Assigned Class">{s.assigned_class_name || '—'}</TableCell>
                    <TableCell data-label="Actions" className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => {
                          setEditStaff({
                            ...s,
                            department_id: s.department_id || '',
                            assigned_class_id: '',
                            assignBranch: s.branch_id || 'all',
                            _username: splitLoginId(s.email).username,
                            _domain: splitLoginId(s.email).domain || generateDomain(schoolIdentifier),
                          });
                          // Fetch assigned class via supabaseRead (bypasses branch_id
                          // injection) so the current assignment is found regardless
                          // of which branch the admin session is scoped to.
                          supabaseRead('Class', {
                            filter: { class_teacher_id: s.id },
                            schoolId: currentUser?.school_id,
                          }).then(cs => {
                            if (cs.length) setEditStaff(p => ({ ...p, assigned_class_id: cs[0].id }));
                          });
                        }}>
                          <Pencil className="w-4 h-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="text-destructive" title="Delete staff" onClick={() => setDeleteTarget(s)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="px-4 pb-4">
            <Paginator total={total} page={page} perPage={PER_PAGE} onPage={setPage} />
          </div></>
        )}
      </div>

      <Dialog open={!!editStaff} onOpenChange={() => setEditStaff(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Edit Staff Member</DialogTitle></DialogHeader>
          {editStaff && (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-2">
                <Label>Full Name</Label>
                <Input value={editStaff.full_name} onChange={e => setEditStaff(p => ({ ...p, full_name: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Email (Login ID)</Label>
                <div className="flex">
                  <input
                    type="text"
                    value={editStaff._username || ''}
                    onChange={e => setEditStaff(p => ({ ...p, _username: e.target.value }))}
                    placeholder="username"
                    className="flex h-9 flex-1 min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-r-none border-r-0"
                  />
                  <span className="inline-flex items-center px-3 h-9 rounded-r-md border border-l-0 border-input bg-muted text-muted-foreground text-sm font-medium whitespace-nowrap select-none">
                    {editStaff._domain || '@—'}
                  </span>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Gmail <span className="text-xs text-muted-foreground">(for messaging, must be @gmail.com)</span></Label>
                <Input type="email" placeholder="staff@gmail.com" value={editStaff.gmail || ''} onChange={e => setEditStaff(p => ({ ...p, gmail: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Department (optional)</Label>
                <Select value={editStaff.department_id || 'none'} onValueChange={v => setEditStaff(p => ({ ...p, department_id: v === 'none' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {departments.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Assign as Class Teacher (optional)</Label>
                {hasBranches && (
                  <Select value={editStaff.assignBranch || 'all'} onValueChange={v => setEditStaff(p => ({ ...p, assignBranch: v, assigned_class_id: '' }))}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="All Branches" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Branches</SelectItem>
                      {activeBranches.map(b => <SelectItem key={b.id} value={b.id}>{b.branch_name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
                <Select value={editStaff.assigned_class_id || 'none'} onValueChange={v => setEditStaff(p => ({ ...p, assigned_class_id: v === 'none' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {sortClasses(
                      hasBranches && editStaff.assignBranch && editStaff.assignBranch !== 'all'
                        ? classes.filter(c => c.branch_id === editStaff.assignBranch)
                        : classes
                    ).map(c => (
                      <SelectItem key={c.id} value={c.id}>
                        {formatClassName(c)} ({c.section}){hasBranches && c.branch_id ? ` — ${activeBranches.find(b => b.id === c.branch_id)?.branch_name || ''}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditStaff(null)}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.full_name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove this staff profile and their login account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}