import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { deleteLoginRecords } from '@/lib/loginRecordCleanup';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Users, Pencil, Trash2, Mail, Send, Loader2, Phone, ShieldOff, ShieldCheck, ShieldAlert, Download } from 'lucide-react';
import { toast } from 'sonner';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import { AppSearchFilterBar } from '@/components/mobile';
import ParentCsvImport from '@/components/parents/ParentCsvImport';
import Paginator from '@/components/ui/Pagination';
import { downloadCsv } from '@/lib/csvExport';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { splitLoginId, generateDomain } from '@/lib/loginDomain';
import { invalidateParents } from '@/lib/cacheInvalidation';
import { listAll } from '@/lib/entityPagination';
import { formatClassName } from '@/lib/classUtils';
import { sendSchoolBroadcast } from '@/lib/schoolMessageFallback';

const PER_PAGE = 20;

export default function ManageParents() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const { planUser } = useSchoolPlan();
  const schoolIdentifier = planUser?.school_identifier || '';
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editParent, setEditParent] = useState(null);
  const [saving, setSaving] = useState(false);
  const [filterClassId, setFilterClassId] = useState('');
  const [exporting, setExporting] = useState(false);
  const [pendingId, setPendingId] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);

  // Announcement state
  const [showAnnounce, setShowAnnounce] = useState(false);
  const [announceForm, setAnnounceForm] = useState({ title: '', body: '' });
  const [sending, setSending] = useState(false);

  const debouncedSearch = useDebouncedValue(search, 350);
  useEffect(() => { setPage(1); }, [debouncedSearch]);

  const { data: pageData, isLoading, isFetching } = useQuery({
    queryKey: ['parents-paginated', currentUser?.school_id || 'none', page, debouncedSearch],
    queryFn: async () => {
      const paged = await base44.entities.Parent.listPaginated({
        sort: '-created_date',
        page,
        perPage: PER_PAGE,
        search: debouncedSearch,
        searchFields: ['full_name', 'email', 'phone'],
      });
      const userIds = paged.records.map(p => p.user_id).filter(Boolean);
      const userStatusMap = {};
      if (userIds.length > 0) {
        const users = await base44.entities.SchoolUser.filter({ id: { $in: userIds } });
        for (const u of users) userStatusMap[u.id] = u.account_status || 'active';
      }
      return {
        ...paged,
        records: paged.records.map(p => ({
          ...p,
          user_account_status: userStatusMap[p.user_id] || 'active',
        })),
      };
    },
    enabled: !!currentUser,
    placeholderData: keepPreviousData,
  });

  /** @type {import('@/types/base44').EntityRecord[]} */
  const parents = pageData?.records || [];
  const total = pageData?.total ?? 0;

  // Classes for dropdown + edit dialog (bounded)
  const { data: classes = [] } = useQuery({ queryKey: ['classes', currentUser?.school_id || 'none'], queryFn: () => base44.entities.Class.list() });

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const allExportParents = await listAll(base44.entities.Parent, '-created_date');
      const allStudents = await listAll(base44.entities.Student, 'full_name');
      const studentMap = {};
      for (const s of allStudents) studentMap[s.id] = s;
      const rows = allExportParents.map(p => ({
        full_name: p.full_name || '',
        email: p.email || '',
        phone: p.phone || '',
        student_admission_numbers: (p.student_ids || []).map(id => studentMap[id]?.admission_number || '').filter(Boolean).join('; '),
      }));
      const headers = ['full_name', 'email', 'phone', 'student_admission_numbers'];
      downloadCsv('parents.csv', headers, rows);
      toast.success(`Exported ${rows.length} parents`);
    } catch (e) {
      toast.error('Could not export parents');
    } finally {
      setExporting(false);
    }
  };

  const executeDelete = async (parent) => {
    setPendingId(parent.id);
    try {
      await base44.entities.Parent.delete(parent.id);
      if (parent.user_id) {
        await base44.entities.SchoolUser.delete(parent.user_id);
        await deleteLoginRecords(parent.email?.toLowerCase());
      }
      invalidateParents(queryClient);
      toast.success('Parent deleted');
    } catch (err) {
      toast.error(err?.message || 'Could not delete parent');
    } finally {
      setPendingId(null);
    }
  };

  const executeAccountStatus = async (parent, status) => {
    setPendingId(parent.id);
    try {
      await base44.entities.SchoolUser.update(parent.user_id, { account_status: status });
      try {
        const loginId = parent.email?.toLowerCase();
        if (loginId) {
          const creds = await base44.entities.LoginCredential.filter({ login_id: loginId });
          for (const c of creds) await base44.entities.LoginCredential.update(c.id, { account_status: status });
          const indices = await base44.entities.LoginIndex.filter({ login_id: loginId });
          for (const i of indices) await base44.entities.LoginIndex.update(i.id, { account_status: status });
        }
      } catch {}
      invalidateParents(queryClient);
      toast.success(`Account ${status}`);
    } catch (err) {
      toast.error(err?.message || 'Could not update account');
    } finally {
      setPendingId(null);
    }
  };

  const handleConfirmProceed = async () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (!action) return;
    if (action.type === 'delete') {
      await executeDelete(action.parent);
    } else if (action.type === 'status') {
      await executeAccountStatus(action.parent, action.status);
    }
  };

  const openEdit = async (parent) => {
    setFilterClassId('');
    const parts = splitLoginId(parent.email);
    // Fetch the linked students by their IDs (bounded, usually 1-5)
    let linkedStudents = [];
    if (parent.student_ids?.length) {
      linkedStudents = await base44.entities.Student.filter({ id: { $in: parent.student_ids } });
    }
    const studentMap = Object.fromEntries(linkedStudents.map(s => [s.id, s]));
    setEditParent({
      ...parent,
      student_ids: parent.student_ids || [],
      _username: parts.username,
      _domain: parts.domain || generateDomain(schoolIdentifier),
      _studentMap: studentMap,
    });
  };

  const toggleStudent = (id) => {
    setEditParent(p => ({
      ...p,
      student_ids: p.student_ids.includes(id)
        ? p.student_ids.filter(s => s !== id)
        : [...p.student_ids, id],
    }));
  };

  // Direct entity update — no backend function, works during credit exhaustion.
  // The data proxy injects school_id and RLS isolates, so this is tenant-safe.
  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const combinedEmail = (editParent._username || '') + (editParent._domain || generateDomain(schoolIdentifier));
    try {
      // If the login email changed, check uniqueness and update SchoolUser + login records.
      if (combinedEmail && combinedEmail !== editParent.email) {
        const newLogin = combinedEmail.toLowerCase();
        const conflicts = await base44.entities.SchoolUser.filter({ login_id: { $in: [newLogin, combinedEmail] } });
        const conflict = conflicts?.find(c => c.id !== editParent.user_id);
        if (conflict) throw new Error('This email is already in use');
        await base44.entities.SchoolUser.update(editParent.user_id, { login_id: newLogin });
        const oldLogin = editParent.email?.toLowerCase();
        if (oldLogin) {
          try {
            const creds = await base44.entities.LoginCredential.filter({ login_id: oldLogin });
            for (const c of creds) await base44.entities.LoginCredential.update(c.id, { login_id: newLogin });
            const indices = await base44.entities.LoginIndex.filter({ login_id: oldLogin });
            for (const i of indices) await base44.entities.LoginIndex.update(i.id, { login_id: newLogin });
          } catch {}
        }
      }

      // Verify linked students belong to this school (data proxy scopes by school_id).
      if (Array.isArray(editParent.student_ids) && editParent.student_ids.length) {
        const validStudents = await base44.entities.Student.filter({ id: { $in: editParent.student_ids } });
        if (validStudents.length !== editParent.student_ids.length) {
          throw new Error('One or more linked students do not belong to your school');
        }
      }

      await base44.entities.Parent.update(editParent.id, {
        full_name: editParent.full_name,
        email: combinedEmail,
        gmail: editParent.gmail || '',
        phone: editParent.phone || '',
        student_ids: editParent.student_ids,
      });
      invalidateParents(queryClient);
      toast.success('Parent updated');
      setEditParent(null);
    } catch (err) {
      toast.error(err?.message || 'Could not update parent');
    } finally {
      setSaving(false);
    }
  };

  // Fetch students by class for the edit dialog class browser
  const { data: editClassStudents = [] } = useQuery({
    queryKey: ['class-students', filterClassId],
    queryFn: () => base44.entities.Student.filter({ class_id: filterClassId }, 'full_name', 500),
    enabled: !!filterClassId && !!editParent,
  });

  const handleSendAnnouncement = async (e) => {
    e.preventDefault();
    if (!announceForm.title.trim() || !announceForm.body.trim()) { toast.error('Title and message are required'); return; }
    setSending(true);
    try {
      const data = await sendSchoolBroadcast({
        school_id: currentUser?.school_id,
        full_name: currentUser?.full_name,
        title: announceForm.title,
        body: announceForm.body,
        target: 'all',
        send_email: true,
      });
      if (data.queued > 0 && data.agent_triggered) {
        toast.success(`Announcement sent — ${data.email_queued} email(s) queued. Superagent triggered to deliver.`);
      } else if (data.queued > 0) {
        toast.success(`Announcement saved + ${data.email_queued} email(s) queued. ${data.pending_reason || 'Superagent will deliver when enabled.'}`);
      } else if (data.pending_reason) {
        toast.success(`Announcement saved to portal inbox. ${data.pending_reason}`);
      } else {
        toast.success('Announcement saved to portal inbox');
      }
      setAnnounceForm({ title: '', body: '' });
      setShowAnnounce(false);
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.message || 'Failed to send announcement');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="page-container">
      <PageHeader title="Manage Parents" subtitle={`${total} parent accounts`}
        actions={
          <div className="flex gap-2 flex-wrap">
            <ParentCsvImport
              onDone={() => invalidateParents(queryClient)}
            />
            <Button variant="outline" onClick={handleExportCsv} disabled={exporting || total === 0} className="rounded-full">
              {exporting ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Download className="w-4 h-4 mr-1" />}Export CSV
            </Button>
            <Button variant="outline" onClick={() => setShowAnnounce(true)} className="rounded-full">
              <Send className="w-4 h-4 mr-2" /> Announce to All
            </Button>
          </div>
        }
      />

      <AppSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search by name, email, or phone..."
      />

      {/* Parent table */}
      <div className="card !p-0 overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-muted-foreground">Loading...</div>
        ) : parents.length === 0 ? (
          <EmptyState
            icon={Users}
            title={total === 0 ? 'No parent accounts yet' : 'No parents match your search'}
            message={total === 0 ? 'Use "Add Parent" to create one.' : 'Try a different search term.'}
          />
        ) : (
          <>
          <div className="overflow-x-auto relative">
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
                  <TableHead>Phone</TableHead>
                  <TableHead>Linked Children</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parents.map(p => {
                  const acctStatus = p.user_account_status || 'active';
                  return (
                  <TableRow key={p.id} className={pendingId === p.id ? 'opacity-50' : ''}>
                    <TableCell data-label="Name" className="font-medium">
                      <div>{p.full_name}</div>
                      {acctStatus !== 'active' && (
                        <span className={`mt-0.5 ${acctStatus === 'suspended' ? 'badge-warning' : 'badge-error'}`}>
                          {acctStatus}
                        </span>
                      )}
                    </TableCell>
                    <TableCell data-label="Email">
                      <a href={`mailto:${p.email}`} className="text-primary hover:underline flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5" />{p.email}
                      </a>
                    </TableCell>
                    <TableCell data-label="Gmail" className="whitespace-nowrap">{p.gmail || '—'}</TableCell>
                    <TableCell data-label="Phone">
                      {p.phone ? (
                        <span className="flex items-center gap-1 text-sm"><Phone className="w-3.5 h-3.5 text-muted-foreground" />{p.phone}</span>
                      ) : '—'}
                    </TableCell>
                    <TableCell data-label="Linked Children">
                      <span className="text-sm text-muted-foreground">{(p.student_names || []).join(', ') || '—'}</span>
                      {p.student_ids?.length > 0 && (
                        <Badge variant="outline" className="ml-2 text-xs">{p.student_ids.length}</Badge>
                      )}
                    </TableCell>
                    <TableCell data-label="Actions" className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => openEdit(p)}>
                          <Pencil className="w-4 h-4" />
                        </Button>
                        {acctStatus === 'active' && (
                          <Button size="icon" variant="ghost" title="Suspend account" onClick={() => setConfirmAction({ type: 'status', parent: p, status: 'suspended' })}>
                            <ShieldAlert className="w-4 h-4 text-warning" />
                          </Button>
                        )}
                        {acctStatus === 'active' && (
                          <Button size="icon" variant="ghost" title="Disable account" onClick={() => setConfirmAction({ type: 'status', parent: p, status: 'disabled' })}>
                            <ShieldOff className="w-4 h-4 text-destructive" />
                          </Button>
                        )}
                        {acctStatus !== 'active' && (
                          <Button size="icon" variant="ghost" title="Enable account" onClick={() => setConfirmAction({ type: 'status', parent: p, status: 'active' })}>
                            <ShieldCheck className="w-4 h-4 text-success" />
                          </Button>
                        )}
                        <Button size="icon" variant="ghost" className="text-destructive" title="Delete parent" onClick={() => setConfirmAction({ type: 'delete', parent: p })}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <div className="px-4 pb-4">
            <Paginator total={total} page={page} perPage={PER_PAGE} onPage={setPage} />
          </div>
          </>
        )}
      </div>

      {/* Edit Parent Dialog */}
      <Dialog open={!!editParent} onOpenChange={() => setEditParent(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Edit Parent</DialogTitle></DialogHeader>
          {editParent && (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-2">
                <Label>Full Name</Label>
                <Input value={editParent.full_name} onChange={e => setEditParent(p => ({ ...p, full_name: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Email (Login ID)</Label>
                <div className="flex">
                  <input
                    type="text"
                    value={editParent._username || ''}
                    onChange={e => setEditParent(p => ({ ...p, _username: e.target.value }))}
                    placeholder="username"
                    className="flex h-9 flex-1 min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-r-none border-r-0"
                  />
                  <span className="inline-flex items-center px-3 h-9 rounded-r-md border border-l-0 border-input bg-muted text-muted-foreground text-sm font-medium whitespace-nowrap select-none">
                    {editParent._domain || '@—'}
                  </span>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Gmail <span className="text-xs text-muted-foreground">(for messaging, must be @gmail.com)</span></Label>
                <Input type="email" placeholder="parent@gmail.com" value={editParent.gmail || ''} onChange={e => setEditParent(p => ({ ...p, gmail: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Phone</Label>
                <Input placeholder="+234..." value={editParent.phone || ''} onChange={e => setEditParent(p => ({ ...p, phone: e.target.value }))} />
              </div>

              <div className="space-y-2">
                <Label>Linked Children</Label>
                {/* Currently linked */}
                {editParent.student_ids.length > 0 && (
                  <div className="flex flex-wrap gap-1 mb-2">
                    {editParent.student_ids.map(id => (
                      <Badge key={id} variant="secondary" className="text-xs gap-1">
                        {editParent._studentMap?.[id]?.full_name || id}
                        <button type="button" className="ml-1 hover:text-destructive" onClick={() => toggleStudent(id)}>×</button>
                      </Badge>
                    ))}
                  </div>
                )}
                {/* Browse by class */}
                <Select value={filterClassId} onValueChange={setFilterClassId}>
                  <SelectTrigger><SelectValue placeholder="— Select class to add/remove students —" /></SelectTrigger>
                  <SelectContent>
                    {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
                  </SelectContent>
                </Select>
                {filterClassId && (
                  <div className="border border-border rounded-lg bg-muted/20 max-h-48 overflow-y-auto">
                    {editClassStudents.length === 0 ? (
                      <p className="text-sm text-muted-foreground py-3 text-center">No students in this class.</p>
                    ) : editClassStudents.map(s => {
                      const checked = editParent.student_ids.includes(s.id);
                      return (
                        <label key={s.id} className={`flex items-center gap-3 px-3 py-2 cursor-pointer transition-colors ${checked ? 'bg-primary/10' : 'hover:bg-muted/50'}`}>
                          <Checkbox checked={checked} onCheckedChange={() => toggleStudent(s.id)} />
                          <span className="text-sm flex-1">{s.full_name}</span>
                          <span className="text-xs text-muted-foreground">{s.admission_number}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditParent(null)}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Announcement Dialog */}
      <Dialog open={showAnnounce} onOpenChange={() => setShowAnnounce(false)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Send Announcement to All Parents</DialogTitle></DialogHeader>
          <form onSubmit={handleSendAnnouncement} className="space-y-4">
            <div className="space-y-2">
              <Label>Subject / Title *</Label>
              <Input placeholder="e.g. Parent-Teacher Meeting Notice" value={announceForm.title} onChange={e => setAnnounceForm(p => ({ ...p, title: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Message *</Label>
              <Textarea rows={5} placeholder="Type your announcement..." value={announceForm.body} onChange={e => setAnnounceForm(p => ({ ...p, body: e.target.value }))} />
            </div>
            <p className="text-xs text-muted-foreground">This will send an email to all {total} parent(s).</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAnnounce(false)}>Cancel</Button>
              <Button type="submit" disabled={sending}>
                {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
                {sending ? 'Sending...' : 'Send to All Parents'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirmAction} onOpenChange={(open) => !open && setConfirmAction(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.type === 'delete'
                ? `Delete parent "${confirmAction?.parent?.full_name}"?`
                : `${confirmAction?.status === 'active' ? 'Enable' : confirmAction?.status === 'suspended' ? 'Suspend' : 'Disable'} account for ${confirmAction?.parent?.full_name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.type === 'delete'
                ? 'This will also remove their login account and cannot be undone.'
                : 'This updates whether the parent can sign in to the school portal.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmProceed}
              className={confirmAction?.type === 'delete' || confirmAction?.status === 'disabled' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : ''}
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}