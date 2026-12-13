import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import MeetLinkField from '@/components/meet/MeetLinkField';
import { Video, Plus, Trash2, Pencil, ExternalLink, CalendarDays, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { format, parseISO, isValid } from 'date-fns';
import PageHeader from '@/components/shared/PageHeader';
import { loadTeacherProfileAndClasses } from '@/lib/staffClassLookup';
import { sanitizeUrl } from '@/lib/htmlUtils';

function formatSafeDate(val) {
  if (!val) return '—';
  const d = parseISO(String(val));
  return isValid(d) ? format(d, 'EEE, MMM d yyyy') : String(val);
}

const EMPTY_FORM = { title: '', meet_url: '', subject: '', scheduled_date: '', scheduled_time: '', duration_minutes: 60, description: '', is_active: true, class_id: '' };

export default function StaffZoom() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { data: teacherLookup } = useQuery({
    queryKey: ['staff-profile-classes', currentUser?.id, currentUser?.school_id],
    queryFn: () => loadTeacherProfileAndClasses(currentUser),
    enabled: !!currentUser?.id,
    staleTime: 300000,
  });
  const myProfile = teacherLookup?.myStaff || null;
  const classes = teacherLookup?.classes || [];
  const { data: meetLinks = [] } = useQuery({ queryKey: ['meet-links'], queryFn: () => base44.entities.ZoomLink.list('-scheduled_date', 200), staleTime: 30000 });

  const assignedClass = myProfile ? classes.find(c => c.class_teacher_id === myProfile.id) : null;

  const myLinks = assignedClass
    ? meetLinks.filter(z => {
        if (z.class_id === assignedClass.id) return true;
        if (z.class_id === 'all' && (!z.branch_id || z.branch_id === assignedClass.branch_id)) return true;
        return false;
      })
    : [];

  const openAdd = () => {
    setForm({ ...EMPTY_FORM, class_id: assignedClass?.id || '' });
    setEditItem(null);
    setShowForm(true);
  };
  const openEdit = (item) => {
    setForm({
      title: item.title || '',
      meet_url: item.meet_url || '',
      subject: item.subject || '',
      class_id: item.class_id || '',
      scheduled_date: item.scheduled_date || '',
      scheduled_time: item.scheduled_time || '',
      duration_minutes: item.duration_minutes || 60,
      description: item.description || '',
      is_active: item.is_active !== false,
    });
    setEditItem(item);
    setShowForm(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.title || !form.meet_url || !form.scheduled_date) { toast.error('Fill in required fields'); return; }
    setSaving(true);
    try {
      const payload = {
        title: form.title,
        meet_url: form.meet_url,
        subject: form.subject || '',
        scheduled_date: form.scheduled_date,
        scheduled_time: form.scheduled_time || '',
        duration_minutes: Number(form.duration_minutes) || 60,
        description: form.description || '',
        is_active: form.is_active !== false,
        class_id: assignedClass?.id,
        created_by_id: myProfile?.id,
        created_by_name: myProfile?.full_name,
      };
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

  if (!assignedClass) {
    return (
      <div className="space-y-4">
        <PageHeader title="Google Meet Sessions" />
        <div className="bg-card rounded-xl border border-border p-10 text-center">
          <Video className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">You are not assigned as a class teacher. Only class teachers can manage Google Meet sessions.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Google Meet Sessions"
        subtitle={<>Sessions for <span className="font-medium text-primary">{assignedClass.name}</span></>}
        actions={<Button onClick={openAdd}><Plus className="w-4 h-4 mr-1" /> Add Session</Button>}
      />

      {myLinks.length === 0 ? (
        <div className="bg-card rounded-xl border border-border p-12 text-center">
          <Video className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No sessions scheduled for {assignedClass.name} yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {myLinks.map(z => (
            <div key={z.id} className="bg-card rounded-xl border border-border p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground truncate">{z.title}</p>
                  <div className="flex gap-1.5 mt-1 flex-wrap">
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
              {z.description && <p className="text-xs text-muted-foreground">{z.description}</p>}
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
            <div className="space-y-2">
              <Label>Subject</Label>
              <Input placeholder="e.g. Mathematics" value={form.subject} onChange={e => setForm(p => ({ ...p, subject: e.target.value }))} />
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
              This Google Meet session will be removed for students in your class.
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