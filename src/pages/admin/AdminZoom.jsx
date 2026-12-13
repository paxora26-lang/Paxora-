import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import MeetLinkField from '@/components/meet/MeetLinkField';
import { Video, Plus, Trash2, Pencil, ExternalLink, CalendarDays, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { format, parseISO, isValid } from 'date-fns';
import PageHeader from '@/components/shared/PageHeader';
import { useBranches } from '@/hooks/useBranches';
import { sanitizeUrl } from '@/lib/htmlUtils';

function formatSafeDate(val) {
  if (!val) return '—';
  const d = parseISO(String(val));
  return isValid(d) ? format(d, 'EEE, MMM d yyyy') : String(val);
}

const EMPTY_FORM = { title: '', meet_url: '', class_id: '', subject: '', scheduled_date: '', scheduled_time: '', duration_minutes: 60, description: '', is_active: true };

// Display a class with its section letter — "Grade 9 A" instead of "Grade 9".
const classDisplayName = (c) => c ? (c.section_letter ? `${c.name} ${c.section_letter}` : c.name) : '—';

export default function AdminZoom() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [filterClass, setFilterClass] = useState('all');
  const [selectedBranch, setSelectedBranch] = useState('all');

  const { activeBranches } = useBranches();
  const { data: meetLinks = [] } = useQuery({ queryKey: ['meet-links'], queryFn: () => base44.entities.ZoomLink.list('-scheduled_date', 200), staleTime: 30000 });
  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list('name', 200), staleTime: 300000 });
  const { data: branches = [] } = useQuery({ queryKey: ['branches'], queryFn: () => base44.entities.Branch.list('-created_date', 200), staleTime: 300000 });

  // Treat the school as multi-branch whenever real branches exist — this shows
  // the branch selector even if the has_branches flag on the admin user isn't set.
  const multiBranch = activeBranches.length > 0;
  const branchName = (id) => branches.find(b => b.id === id)?.branch_name || '';

  // Classes filtered by the selected branch (form).
  const branchClasses = multiBranch
    ? classes.filter(c => c.branch_id === selectedBranch)
    : classes;

  const openAdd = () => {
    setForm(EMPTY_FORM);
    // For multi-branch schools, force the admin to pick a branch first.
    setSelectedBranch(multiBranch ? '' : 'all');
    setEditItem(null);
    setShowForm(true);
  };
  const openEdit = (item) => {
    // Pre-select the branch stored on the session (fall back to the class's branch).
    const cls = classes.find(c => c.id === item.class_id);
    setSelectedBranch(item.branch_id || cls?.branch_id || (multiBranch ? '' : 'all'));
    setForm({
      title: item.title || '',
      meet_url: item.meet_url || '',
      class_id: item.class_id || '',
      subject: item.subject || '',
      scheduled_date: item.scheduled_date || '',
      scheduled_time: item.scheduled_time || '',
      duration_minutes: item.duration_minutes || 60,
      description: item.description || '',
      is_active: item.is_active !== false,
    });
    setEditItem(item);
    setShowForm(true);
  };

  const handleBranchChange = (v) => {
    setSelectedBranch(v);
    // Reset class_id if the current class doesn't belong to the new branch.
    if (form.class_id && form.class_id !== 'all') {
      const stillValid = classes.find(c => c.id === form.class_id && c.branch_id === v);
      if (!stillValid) setForm(p => ({ ...p, class_id: '' }));
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.title || !form.meet_url || !form.class_id || !form.scheduled_date) { toast.error('Fill in required fields'); return; }
    if (multiBranch && !selectedBranch) { toast.error('Please select a branch'); return; }
    // Resolve the branch_id to store on the session.
    const classBranch = form.class_id !== 'all' ? classes.find(c => c.id === form.class_id)?.branch_id : null;
    const branch_id = multiBranch ? selectedBranch : (classBranch || null);
    const payload = {
      title: form.title,
      meet_url: form.meet_url,
      class_id: form.class_id,
      subject: form.subject || '',
      scheduled_date: form.scheduled_date,
      scheduled_time: form.scheduled_time || '',
      duration_minutes: Number(form.duration_minutes) || 60,
      description: form.description || '',
      is_active: form.is_active !== false,
      branch_id,
    };
    setSaving(true);
    try {
      if (editItem) {
        await base44.entities.ZoomLink.update(editItem.id, payload);
        toast.success('Session updated');
      } else {
        await base44.entities.ZoomLink.create(payload);
        toast.success('Session added');
      }
      queryClient.invalidateQueries({ queryKey: ['meet-links'] });
      setShowForm(false);
    } catch (err) {
      toast.error(err?.message || 'Failed to save session');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    const item = deleteTarget;
    if (!item) return;
    setDeleteTarget(null);
    try {
      await base44.entities.ZoomLink.delete(item.id);
      queryClient.invalidateQueries({ queryKey: ['meet-links'] });
      toast.success('Deleted');
    } catch (err) {
      toast.error(err?.message || 'Failed to delete session');
    }
  };

  const getClassName = (id) => id === 'all' ? 'All Classes' : classDisplayName(classes.find(c => c.id === id));
  const filtered = meetLinks.filter(z => filterClass === 'all' || z.class_id === filterClass);

  return (
    <div className="space-y-6">
      <PageHeader title="Google Meet Sessions" subtitle="Schedule and manage online class sessions"
        actions={<Button onClick={openAdd}><Plus className="w-4 h-4 mr-1" /> Add Session</Button>}
      />

      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground">Filter by Class:</span>
        <Select value={filterClass} onValueChange={setFilterClass}>
          <SelectTrigger className="w-44">
            <SelectValue placeholder="All Classes" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Classes</SelectItem>
            {classes.map(c => <SelectItem key={c.id} value={c.id}>{classDisplayName(c)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-card rounded-xl border border-border p-12 text-center">
          <Video className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No sessions scheduled yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(z => (
            <div key={z.id} className="bg-card rounded-xl border border-border p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground truncate">{z.title}</p>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {multiBranch && z.branch_id && <Badge variant="secondary" className="text-xs">{branchName(z.branch_id)}</Badge>}
                    <Badge variant="secondary" className="text-xs">{getClassName(z.class_id)}</Badge>
                    {z.subject && <Badge variant="outline" className="text-xs">{z.subject}</Badge>}
                    {!z.is_active && <Badge className="text-xs bg-red-100 text-red-700 border-0">Hidden</Badge>}
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEdit(z)}>
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => setDeleteTarget(z)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5" />
                  {formatSafeDate(z.scheduled_date)}
                </div>
                {z.scheduled_time && (
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {z.scheduled_time} · {z.duration_minutes} min
                  </div>
                )}
              </div>
              {z.description && <p className="text-xs text-muted-foreground line-clamp-2">{z.description}</p>}
              {sanitizeUrl(z.meet_url) && (
                <a href={sanitizeUrl(z.meet_url)} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-2 text-xs text-primary hover:underline font-medium">
                  <ExternalLink className="w-3.5 h-3.5" /> Join Google Meet
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editItem ? 'Edit Session' : 'Add Google Meet Session'}</DialogTitle></DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-2">
              <Label>Title *</Label>
              <Input placeholder="e.g. Mathematics Revision" value={form.title} onChange={e => setForm(p => ({ ...p, title: e.target.value }))} />
            </div>
            <MeetLinkField
              value={form.meet_url}
              onChange={(url) => setForm(p => ({ ...p, meet_url: url }))}
              sessionData={{ title: form.title, scheduled_date: form.scheduled_date, scheduled_time: form.scheduled_time, duration_minutes: form.duration_minutes, description: form.description }}
            />
            {multiBranch && (
              <div className="space-y-2">
                <Label>Branch *</Label>
                <Select value={selectedBranch} onValueChange={handleBranchChange}>
                  <SelectTrigger><SelectValue placeholder="Select Branch" /></SelectTrigger>
                  <SelectContent>
                    {activeBranches.map(b => <SelectItem key={b.id} value={b.id}>{b.branch_name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">A session belongs to one branch — Grade 8 A in Havilla won't collide with Grade 8 A in Overcomers.</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Class *</Label>
                <Select value={form.class_id} onValueChange={v => setForm(p => ({ ...p, class_id: v }))} disabled={multiBranch && !selectedBranch}>
                  <SelectTrigger><SelectValue placeholder={multiBranch && !selectedBranch ? 'Select branch first' : 'Select Class'} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{multiBranch ? 'All Classes in Branch' : 'All Classes'}</SelectItem>
                    {branchClasses.map(c => <SelectItem key={c.id} value={c.id}>{classDisplayName(c)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Subject</Label>
                <Input placeholder="e.g. Mathematics" value={form.subject} onChange={e => setForm(p => ({ ...p, subject: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Date *</Label>
                <Input type="date" value={form.scheduled_date} onChange={e => setForm(p => ({ ...p, scheduled_date: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Time</Label>
                <Input type="time" value={form.scheduled_time} onChange={e => setForm(p => ({ ...p, scheduled_time: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Duration (minutes)</Label>
              <Input type="number" min={15} value={form.duration_minutes} onChange={e => setForm(p => ({ ...p, duration_minutes: Number(e.target.value) }))} />
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea rows={2} placeholder="Optional notes..." value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} />
            </div>
            <label className="flex items-center gap-2 cursor-pointer text-sm">
              <input type="checkbox" checked={form.is_active} onChange={e => setForm(p => ({ ...p, is_active: e.target.checked }))} className="w-4 h-4 rounded" />
              Visible to students
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? 'Saving...' : editItem ? 'Update' : 'Add Session'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{deleteTarget?.title}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This online session will be permanently removed.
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