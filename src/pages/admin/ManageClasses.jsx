import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { BookOpen, Plus, Loader2, Pencil, Download, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import ClassCsvImport from '@/components/classes/ClassCsvImport';
import PageHeader from '@/components/shared/PageHeader';
import { AppSegmentedTabs, AppListCard } from '@/components/mobile';
import { downloadCsv } from '@/lib/csvExport';
import { useBranches } from '@/hooks/useBranches';
import BranchSelector from '@/components/branches/BranchSelector';
import { invalidateClasses } from '@/lib/cacheInvalidation';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { formatClassName, sortClasses } from '@/lib/classUtils';

const SECTIONS = [
  { value: 'Primary', label: 'Primary' },
  { value: 'Junior Secondary', label: 'Junior Secondary (JSS)' },
  { value: 'Senior Secondary', label: 'Senior Secondary (SSS)' },
];

const emptyForm = { name: '', section_letter: '', section: '', branch_id: '', class_teacher_id: '' };

export default function ManageClasses() {
  const queryClient = useQueryClient();
  const { hasBranches, activeBranches } = useBranches();
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editClass, setEditClass] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleteClass, setDeleteClass] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [filterSection, setFilterSection] = useState('all');
  const [filterBranch, setFilterBranch] = useState('all');

  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list('name', 200), staleTime: 0 });
  const { data: staff = [] } = useQuery({ queryKey: ['staff'], queryFn: () => base44.entities.StaffMember.list('full_name', 100), staleTime: 60000 });

  const getBranchName = (id) => {
    if (!id) return null;
    return activeBranches.find((b) => b.id === id)?.branch_name || null;
  };

  const getTeacherName = (id) => staff.find(s => s.id === id)?.full_name || '—';

  // Export classes in the same format the CSV import expects — resolves the
  // class teacher id back to the staff member's full name for round-tripping.
  const handleExportCsv = () => {
    const headers = ['name', 'section', 'class_teacher_name'];
    const rows = classes.map(c => ({
      name: c.name || '',
      section: c.section || '',
      class_teacher_name: c.class_teacher_id ? (staff.find(s => s.id === c.class_teacher_id)?.full_name || '') : '',
    }));
    downloadCsv('classes.csv', headers, rows);
    toast.success(`Exported ${rows.length} classes`);
  };

  const grouped = useMemo(() => {
    let filtered = sortClasses(filterSection === 'all' ? classes : classes.filter(c => c.section === filterSection));
    if (hasBranches && filterBranch !== 'all') {
      filtered = filtered.filter(c => c.branch_id === filterBranch);
    }
    return {
      'Primary': filtered.filter(c => c.section === 'Primary'),
      'Junior Secondary': filtered.filter(c => c.section === 'Junior Secondary'),
      'Senior Secondary': filtered.filter(c => c.section === 'Senior Secondary'),
    };
  }, [classes, filterSection, filterBranch, hasBranches, activeBranches]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.section) { toast.error('Name and section are required'); return; }
    if (hasBranches && !form.branch_id) { toast.error('Please select a branch'); return; }
    setLoading(true);
    try {
      const data = { name: form.name.trim(), section: form.section };
      if (form.section_letter.trim()) data.section_letter = form.section_letter.trim();
      if (form.branch_id) data.branch_id = form.branch_id;
      if (form.class_teacher_id) data.class_teacher_id = form.class_teacher_id;
      const result = await base44.entities.Class.create(data);
      // Add the new class directly to the cache for instant feedback, then
      // invalidate so the next refetch gets the full sorted list from Supabase
      // (the sync is now blocking with a 500ms timeout, so the record is in
      // Supabase before this refetch fires).
      const newClass = result?.data || result;
      if (newClass && newClass.id) {
        queryClient.setQueryData(['classes'], /** @param {any[] | undefined} old */ (old) => [...(old || []), newClass]);
      }
      // Don't invalidate immediately — the direct cache injection above
      // already shows the new class.  Invalidating would trigger an instant
      // refetch that can hit a stale per-instance Supabase cache (30s TTL,
      // not shared across serverless instances), returning the old list
      // and making the new class disappear.  The next natural refetch
      // (mount/focus) picks up the Supabase record after the TTL expires.
      toast.success('Class created');
      setForm(emptyForm);
      setShowForm(false);
    } catch (err) {
      toast.error(err.message || 'Failed to create class');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const data = { name: editClass.name, section: editClass.section };
      if (editClass.section_letter) data.section_letter = editClass.section_letter;
      if (editClass.branch_id) data.branch_id = editClass.branch_id;
      data.class_teacher_id = editClass.class_teacher_id || '';
      await base44.entities.Class.update(editClass.id, data);
      invalidateClasses(queryClient);
      toast.success('Class updated');
      setEditClass(null);
    } catch (err) {
      toast.error(err.message || 'Failed to update class');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClick = async (cls) => {
    // Block deletion if students are still assigned to this class —
    // deleting would orphan their class_id reference.
    // If the check itself fails (transient Supabase/DB error), don't
    // block the user — proceed to the confirmation dialog so they can
    // still delete.  The dialog is the final gate, not the pre-check.
    try {
      const students = await base44.entities.Student.filter({ class_id: cls.id }, undefined, 1, 0);
      if (students && students.length > 0) {
        toast.error('Cannot delete: students are still assigned to this class. Reassign them first.');
        return;
      }
    } catch (err) {
      console.warn('[ManageClasses] Pre-delete student check failed, proceeding to dialog:', err?.message);
    }
    setDeleteClass(cls);
  };

  const handleDeleteConfirm = async () => {
    setDeleting(true);
    try {
      await base44.entities.Class.delete(deleteClass.id);
      invalidateClasses(queryClient);
      toast.success('Class deleted');
      setDeleteClass(null);
    } catch (err) {
      toast.error(err.message || 'Failed to delete class');
    } finally {
      setDeleting(false);
    }
  };

  const ClassGroup = ({ title, items }) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-2 mb-5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
          <span className="text-xs text-muted-foreground tabular-nums">{items.length}</span>
        </div>
        <div className="space-y-2">
          {items.map(c => (
            <AppListCard
              key={c.id}
              title={formatClassName(c)}
              subtitle={[
                c.class_teacher_id ? `Teacher: ${getTeacherName(c.class_teacher_id)}` : 'No class teacher',
                hasBranches && getBranchName(c.branch_id) ? getBranchName(c.branch_id) : null,
              ].filter(Boolean).join(' · ')}
              actions={
                <>
                  <Button size="icon" variant="ghost" aria-label={`Edit ${formatClassName(c)}`} onClick={() => setEditClass({ ...c })}>
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <Button size="icon" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Delete ${formatClassName(c)}`} onClick={() => handleDeleteClick(c)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </>
              }
            />
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Manage Classes" subtitle={`${classes.length} classes`}
        actions={
          <div className="flex gap-2 flex-wrap">
            <ClassCsvImport
              staff={staff}
              onDone={() => queryClient.invalidateQueries({ queryKey: ['classes'] })}
            />
            <Button variant="outline" onClick={handleExportCsv} disabled={classes.length === 0}>
              <Download className="w-4 h-4 mr-1" />Export CSV
            </Button>
            <Button onClick={() => setShowForm(!showForm)} className="shrink-0">
              <Plus className="w-4 h-4 mr-2" /> Add Class
            </Button>
          </div>
        }
      />

      {showForm && (
        <Card>
          <CardHeader><CardTitle className="text-base">New Class</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              {hasBranches && (
                <BranchSelector value={form.branch_id} onChange={(v) => setForm(p => ({ ...p, branch_id: v }))} required />
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Class Name *</Label>
                  <Input placeholder="e.g. Grade 9" value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Section Letter <span className="text-xs text-muted-foreground">(optional)</span></Label>
                  <Input placeholder="e.g. A" value={form.section_letter} onChange={e => setForm(p => ({ ...p, section_letter: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Section *</Label>
                  <Select value={form.section} onValueChange={v => setForm(p => ({ ...p, section: v }))}>
                    <SelectTrigger><SelectValue placeholder="Select section" /></SelectTrigger>
                    <SelectContent>
                      {SECTIONS.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Class Teacher{hasBranches && form.branch_id ? ` (${getBranchName(form.branch_id) || ''} staff)` : ''}</Label>
                <Select value={form.class_teacher_id || 'none'} onValueChange={v => setForm(p => ({ ...p, class_teacher_id: v === 'none' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {(hasBranches && form.branch_id ? staff.filter(s => s.branch_id === form.branch_id) : staff).map(s => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.full_name}{hasBranches && s.branch_id ? ` — ${getBranchName(s.branch_id) || ''}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={loading}>
                  {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Create Class
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Filter tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 min-w-0">
          <AppSegmentedTabs
            value={filterSection}
            onChange={setFilterSection}
            items={[
              { value: 'all', label: 'All' },
              { value: 'Primary', label: 'Primary' },
              { value: 'Junior Secondary', label: 'JSS' },
              { value: 'Senior Secondary', label: 'SSS' },
            ]}
          />
        </div>
        {hasBranches && activeBranches.length > 0 && (
          <Select value={filterBranch} onValueChange={setFilterBranch}>
            <SelectTrigger className="w-full sm:w-48 h-10 rounded-full text-xs">
              <SelectValue placeholder="All branches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Branches</SelectItem>
              {activeBranches.map(b => <SelectItem key={b.id} value={b.id}>{b.branch_name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      {classes.length === 0 ? (
        <div className="p-12 text-center bg-card rounded-xl border border-border">
          <BookOpen className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No classes yet</p>
        </div>
      ) : (
        <div>
          <ClassGroup title="Primary" items={grouped['Primary']} />
          <ClassGroup title="Junior Secondary" items={grouped['Junior Secondary']} />
          <ClassGroup title="Senior Secondary" items={grouped['Senior Secondary']} />
        </div>
      )}

      <Dialog open={!!editClass} onOpenChange={() => setEditClass(null)}>
        <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Edit Class</DialogTitle></DialogHeader>
          {editClass && (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Class Name</Label>
                  <Input value={editClass.name} onChange={e => setEditClass(p => ({ ...p, name: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Section Letter</Label>
                  <Input value={editClass.section_letter || ''} onChange={e => setEditClass(p => ({ ...p, section_letter: e.target.value }))} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Section</Label>
                <Select value={editClass.section} onValueChange={v => setEditClass(p => ({ ...p, section: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SECTIONS.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {hasBranches && (
                <BranchSelector value={editClass.branch_id || ''} onChange={(v) => setEditClass(p => ({ ...p, branch_id: v }))} filterActiveOnly={false} />
              )}
              <div className="space-y-2">
                <Label>Class Teacher{hasBranches && editClass.branch_id ? ` (${getBranchName(editClass.branch_id) || ''} staff)` : ''}</Label>
                <Select value={editClass.class_teacher_id || 'none'} onValueChange={v => setEditClass(p => ({ ...p, class_teacher_id: v === 'none' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {(hasBranches && editClass.branch_id ? staff.filter(s => s.branch_id === editClass.branch_id || s.id === editClass.class_teacher_id) : staff).map(s => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.full_name}{hasBranches && s.branch_id ? ` — ${getBranchName(s.branch_id) || ''}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditClass(null)}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteClass} onOpenChange={(open) => !open && setDeleteClass(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete class?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete <strong>{formatClassName(deleteClass)}</strong>.
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}