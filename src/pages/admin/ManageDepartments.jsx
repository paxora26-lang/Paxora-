import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Building2, Plus, Pencil, Trash2, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/shared/PageHeader';
import { AppListCard } from '@/components/mobile';

export default function ManageDepartments() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [editDept, setEditDept] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data: departments = [], isLoading } = useQuery({
    queryKey: ['departments'],
    queryFn: () => base44.entities.Department.list('name', 100),
    staleTime: 0,
  });

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) { toast.error('Department name is required'); return; }
    setSaving(true);
    try {
      const result = await base44.entities.Department.create({ name: newName.trim() });
      const newDept = result?.data || result;
      if (newDept && newDept.id) {
        queryClient.setQueryData(['departments'], /** @param {any[] | undefined} old */ (old) => [...(old || []), newDept]);
      }
      // Don't invalidate — direct cache injection shows the new department.
      // Invalidating would trigger a refetch that can hit a stale per-instance
      // Supabase cache (30s TTL, not shared across serverless instances) and
      // make the new department disappear.
      toast.success('Department created');
      setNewName('');
      setShowForm(false);
    } catch (err) {
      toast.error(err?.message || 'Failed to create department');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editDept.name.trim()) { toast.error('Department name is required'); return; }
    setSaving(true);
    try {
      await base44.entities.Department.update(editDept.id, { name: editDept.name.trim() });
      // Directly patch the cache instead of invalidating — invalidating would
      // trigger a refetch that can hit a stale per-instance Supabase cache
      // (30s TTL, not shared across serverless instances), reverting the name
      // and making it look like the edit didn't work.
      queryClient.setQueryData(['departments'], /** @param {any[] | undefined} old */ (old) =>
        (old || []).map(d => d.id === editDept.id ? { ...d, name: editDept.name.trim() } : d)
      );
      toast.success('Department updated');
      setEditDept(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to update department');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await base44.entities.Department.delete(deleteTarget.id);
      queryClient.setQueryData(['departments'], /** @param {any[] | undefined} old */ (old) => (old || []).filter(d => d.id !== deleteTarget.id));
      toast.success('Department deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to delete department');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Departments" subtitle="Manage Senior Secondary School departments (e.g. Science, Arts, Commercial)"
        actions={
          <Button onClick={() => { setNewName(''); setShowForm(true); }}>
            <Plus className="w-4 h-4 mr-2" /> Add Department
          </Button>
        }
      />

      {showForm && (
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">New Department</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1 space-y-1">
                <Label>Department Name *</Label>
                <Input
                  placeholder="e.g. Science, Arts, Commercial"
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  className="h-11 rounded-xl"
                  autoFocus
                />
              </div>
              <div className="flex items-end gap-2">
                <Button type="button" variant="outline" className="flex-1 sm:flex-none rounded-full h-11" onClick={() => setShowForm(false)}>Cancel</Button>
                <Button type="submit" disabled={saving} className="flex-1 sm:flex-none rounded-full h-11">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span className="ml-1">Save</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <div className="p-8 text-center text-muted-foreground">Loading...</div>
      ) : departments.length === 0 ? (
        <div className="p-16 text-center bg-card rounded-2xl border border-border">
          <Building2 className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
          <p className="font-medium text-foreground">No departments yet</p>
          <p className="text-sm text-muted-foreground mt-1">Add departments for Senior Secondary students (Science, Arts, Commercial, etc.)</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {departments.map(dept => (
            <AppListCard
              key={dept.id}
              icon={Building2}
              iconBgClass="bg-primary/10 text-primary"
              title={dept.name}
              subtitle="Senior Secondary"
              actions={
                <>
                  <Button size="icon" variant="ghost" aria-label={`Edit ${dept.name}`} onClick={() => setEditDept({ ...dept })}>
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <Button size="icon" variant="ghost" className="text-destructive" aria-label={`Delete ${dept.name}`} onClick={() => setDeleteTarget(dept)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </>
              }
            />
          ))}
        </div>
      )}

      <Dialog open={!!editDept} onOpenChange={() => setEditDept(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Edit Department</DialogTitle></DialogHeader>
          {editDept && (
            <form onSubmit={handleUpdate} className="space-y-4">
              <div className="space-y-2">
                <Label>Department Name *</Label>
                <Input
                  value={editDept.name}
                  onChange={e => setEditDept(p => ({ ...p, name: e.target.value }))}
                  autoFocus
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditDept(null)}>Cancel</Button>
                <Button type="submit" disabled={saving}>
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save Changes'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete department?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete department <strong>{deleteTarget?.name}</strong>? Students in this department will lose their department assignment.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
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