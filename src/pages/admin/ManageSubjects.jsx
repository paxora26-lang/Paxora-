import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { BookOpen, Plus, Pencil, Archive, Trash2 } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';
import SubjectCsvImport from '@/components/subjects/SubjectCsvImport';
import PageHeader from '@/components/shared/PageHeader';
import { AppSegmentedTabs, AppListCard } from '@/components/mobile';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const SECTIONS = [
  { value: 'Primary', label: 'Primary' },
  { value: 'Junior Secondary', label: 'Junior Secondary (JSS)' },
  { value: 'Senior Secondary', label: 'Senior Secondary (SSS)' },
  { value: 'All Secondary', label: 'All Secondary (JSS + SSS)' },
  { value: 'Both', label: 'Both (Primary + Secondary)' },
];

const needsDept = (section) => section === 'Senior Secondary' || section === 'Both' || section === 'All Secondary';

const emptyForm = { name: '', section: 'Primary', department_id: '', department_ids: [], is_active: true };

export default function ManageSubjects() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(false);
  const [editSubject, setEditSubject] = useState(null);
  const [saving, setSaving] = useState(false);
  const [filterSection, setFilterSection] = useState('all');
  const [deleteSubject, setDeleteSubject] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data: subjects = [] } = useQuery({ queryKey: ['subjects'], queryFn: () => base44.entities.Subject.list(), staleTime: 30000 });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list(), staleTime: 60000 });

  const getDeptName = (id) => departments.find(d => d.id === id)?.name || '—';

  const toggleDeptId = (list, id) =>
    list.includes(id) ? list.filter(x => x !== id) : [...list, id];

  const getDeptNames = (ids) =>
    (ids || []).map(id => getDeptName(id)).filter(Boolean);

  const filtered = useMemo(() =>
    subjects.filter(s => filterSection === 'all' || s.section === filterSection),
    [subjects, filterSection]
  );

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { toast.error('Subject name is required'); return; }
    setLoading(true);
    try {
      const data = { name: form.name.trim(), section: form.section, is_active: true };
      if (form.department_ids && form.department_ids.length > 0) {
        data.department_ids = form.department_ids;
        // Mirror to legacy single-dept field when exactly one department is
        // selected, for backward compatibility with older code paths.
        if (form.department_ids.length === 1) data.department_id = form.department_ids[0];
      }
      const result = await base44.entities.Subject.create(data);
      const newSubject = result?.data || result;
      if (newSubject && newSubject.id) {
        queryClient.setQueryData(['subjects'], /** @param {any[] | undefined} old */ (old) => [...(old || []), newSubject]);
      }
      // Don't invalidate immediately — the direct cache injection above
      // already shows the new subject.  Invalidating would trigger an instant
      // refetch that can hit a stale per-instance Supabase cache (30s TTL,
      // not shared across serverless instances), returning the old list
      // and making the new subject disappear.
      toast.success('Subject created');
      setForm(emptyForm);
      setShowForm(false);
    } catch (err) {
      toast.error(err?.message || 'Failed to create subject');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const data = { name: editSubject.name, section: editSubject.section, is_active: editSubject.is_active };
      if (editSubject.department_ids && editSubject.department_ids.length > 0) {
        data.department_ids = editSubject.department_ids;
        data.department_id = editSubject.department_ids.length === 1 ? editSubject.department_ids[0] : null;
      } else {
        data.department_ids = [];
        data.department_id = null;
      }
      await base44.entities.Subject.update(editSubject.id, data);
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
      toast.success('Subject updated');
      setEditSubject(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to update subject');
    } finally {
      setSaving(false);
    }
  };

  // ── Optimistic mutations — UI updates instantly, rolls back on error ──
  const toggleArchiveMutation = useMutation({
    mutationFn: /** @param {Record<string, any>} subject */ async (subject) => {
      await base44.entities.Subject.update(subject.id, { is_active: !subject.is_active });
      return subject;
    },
    onMutate: async (subject) => {
      await queryClient.cancelQueries({ queryKey: ['subjects'] });
      const snapshot = queryClient.getQueryData(['subjects']);
      queryClient.setQueryData(['subjects'], /** @param {any[] | undefined} old */ (old) => (old || []).map((s) => (s.id === subject.id ? { ...s, is_active: !subject.is_active } : s)));
      return { snapshot };
    },
    onError: (_e, _subject, ctx) => {
      if (ctx?.snapshot !== undefined) queryClient.setQueryData(['subjects'], ctx.snapshot);
      toast.error('Failed to archive subject');
    },
    onSuccess: (_d, subject) => {
      toast.success(subject.is_active ? 'Subject archived' : 'Subject restored');
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
    },
  });

  const deleteSubjectMutation = useMutation({
    mutationFn: /** @param {Record<string, any>} subject */ async (subject) => {
      await base44.entities.Subject.delete(subject.id);
      return subject;
    },
    onMutate: async (subject) => {
      await queryClient.cancelQueries({ queryKey: ['subjects'] });
      const snapshot = queryClient.getQueryData(['subjects']);
      queryClient.setQueryData(['subjects'], /** @param {any[] | undefined} old */ (old) => (old || []).filter((s) => s.id !== subject.id));
      return { snapshot };
    },
    onError: (_e, _subject, ctx) => {
      if (ctx?.snapshot !== undefined) queryClient.setQueryData(['subjects'], ctx.snapshot);
      toast.error('Failed to delete subject');
    },
    onSuccess: () => {
      toast.success('Subject deleted');
      setDeleteSubject(null);
      queryClient.invalidateQueries({ queryKey: ['subjects'] });
    },
  });

  const toggleArchive = (subject) => {
    toggleArchiveMutation.mutateAsync(subject).catch(() => {});
  };

  const handleDelete = () => {
    if (!deleteSubject) return;
    setDeleting(true);
    deleteSubjectMutation.mutateAsync(deleteSubject).catch(() => {}).finally(() => setDeleting(false));
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Manage Subjects" subtitle={`${subjects.filter(s => s.is_active !== false).length} active subjects`}
        actions={
          <div className="flex gap-2 shrink-0">
            <SubjectCsvImport departments={departments} onDone={() => queryClient.invalidateQueries({ queryKey: ['subjects'] })} />
            <Button onClick={() => setShowForm(!showForm)}>
              <Plus className="w-4 h-4 mr-2" /> Add Subject
            </Button>
          </div>
        }
      />

      {showForm && (
        <Card>
          <CardHeader><CardTitle className="text-base">New Subject</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Subject Name *</Label>
                  <Input placeholder="e.g. Mathematics" value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Section *</Label>
                  <Select value={form.section} onValueChange={v => setForm(p => ({ ...p, section: v, department_id: '' }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {SECTIONS.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {needsDept(form.section) && (
                  <div className="space-y-2">
                    <Label>Departments <span className="text-xs text-muted-foreground font-normal">(leave empty for general / all departments)</span></Label>
                    <div className="flex flex-wrap gap-2">
                      {departments.length === 0 && <p className="text-xs text-muted-foreground">No departments configured.</p>}
                      {departments.map(d => {
                        const checked = (form.department_ids || []).includes(d.id);
                        return (
                          <label key={d.id} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border cursor-pointer text-sm transition-colors ${checked ? 'bg-primary/10 border-primary text-primary' : 'bg-card border-border hover:border-primary/40'}`}>
                            <Checkbox checked={checked} onCheckedChange={() => setForm(p => ({ ...p, department_ids: toggleDeptId(p.department_ids || [], d.id) }))} />
                            {d.name}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
              <div className="flex gap-2 flex-wrap">
                <Button type="submit" disabled={loading}>{loading ? 'Creating...' : 'Create Subject'}</Button>
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <AppSegmentedTabs
        value={filterSection}
        onChange={setFilterSection}
        items={[
          { value: 'all', label: 'All' },
          { value: 'Primary', label: 'Primary' },
          { value: 'Junior Secondary', label: 'JSS' },
          { value: 'Senior Secondary', label: 'SSS' },
          { value: 'All Secondary', label: 'All Secondary' },
          { value: 'Both', label: 'Both' },
        ]}
      />

      {filtered.length === 0 ? (
        <div className="bg-card rounded-2xl border border-border p-12 text-center">
          <BookOpen className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No subjects found</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(s => {
            const ids = s.department_ids?.length ? s.department_ids : (s.department_id ? [s.department_id] : []);
            const deptLabel = ids.length ? getDeptNames(ids).join(', ') : 'General';
            return (
              <AppListCard
                key={s.id}
                className={s.is_active === false ? 'opacity-60' : ''}
                title={s.name}
                subtitle={`${s.section} · ${deptLabel}`}
                statusText={s.is_active === false ? 'Archived' : 'Active'}
                statusTone={s.is_active === false ? 'error' : 'success'}
                actions={
                  <>
                    <Button size="icon" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setEditSubject({ ...s, department_ids: s.department_ids?.length ? s.department_ids : (s.department_id ? [s.department_id] : []) })}>
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button size="icon" variant="ghost" aria-label={s.is_active === false ? `Restore ${s.name}` : `Archive ${s.name}`} onClick={() => toggleArchive(s)} title={s.is_active === false ? 'Restore' : 'Archive'}>
                      <Archive className="w-4 h-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Delete ${s.name}`} onClick={() => setDeleteSubject(s)} title="Delete">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </>
                }
              />
            );
          })}
        </div>
      )}

      <Dialog open={!!editSubject} onOpenChange={() => setEditSubject(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Edit Subject</DialogTitle></DialogHeader>
          {editSubject && (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-2">
                <Label>Subject Name</Label>
                <Input value={editSubject.name} onChange={e => setEditSubject(p => ({ ...p, name: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Section</Label>
                <Select value={editSubject.section} onValueChange={v => setEditSubject(p => ({ ...p, section: v, department_id: '' }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SECTIONS.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {needsDept(editSubject.section) && (
                <div className="space-y-2">
                  <Label>Departments <span className="text-xs text-muted-foreground font-normal">(leave empty for general / all departments)</span></Label>
                  <div className="flex flex-wrap gap-2">
                    {departments.length === 0 && <p className="text-xs text-muted-foreground">No departments configured.</p>}
                    {departments.map(d => {
                      const checked = (editSubject.department_ids || []).includes(d.id);
                      return (
                        <label key={d.id} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border cursor-pointer text-sm transition-colors ${checked ? 'bg-primary/10 border-primary text-primary' : 'bg-card border-border hover:border-primary/40'}`}>
                          <Checkbox checked={checked} onCheckedChange={() => setEditSubject(p => ({ ...p, department_ids: toggleDeptId(p.department_ids || [], d.id) }))} />
                          {d.name}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditSubject(null)}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteSubject} onOpenChange={() => setDeleteSubject(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete subject?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete "{deleteSubject?.name}". This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}