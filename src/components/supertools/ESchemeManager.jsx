import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Plus, Pencil, Trash2, Upload, FileStack, Loader2, Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { uploadPublicFile } from '@/lib/fileUpload';
import { sanitizeUrl } from '@/lib/htmlUtils';

const EMPTY = { title: '', subject: '', section: 'All', class_id: '', term: 'First Term', session: '', file_url: '', description: '', is_published: true };

export default function ESchemeManager() {
  const { currentUser } = useSchoolAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(/** @type {typeof EMPTY & Record<string, any>} */ (EMPTY));
  const [editing, setEditing] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { data: schemes = [], isLoading } = useQuery({ queryKey: ['eschemes'], queryFn: () => base44.entities.EScheme.list('-created_date', 100), staleTime: 30000 });
  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list('name', 200), staleTime: 300000 });

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const { file_url } = await uploadPublicFile(file, { maxBytes: 2 * 1024 * 1024 });
      if (!file_url) throw new Error('Upload returned no URL');
      set('file_url', file_url);
      toast.success('File uploaded');
    } catch (err) {
      toast.error(err?.message || 'Upload failed — file storage is currently unavailable');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    if (!form.title.trim() || !form.subject.trim()) { toast.error('Title and subject are required'); return; }
    setSaving(true);
    try {
      const data = { ...form, created_by_id: currentUser?.id, created_by_name: currentUser?.full_name };
      if (editing) { await base44.entities.EScheme.update(editing, data); }
      else { await base44.entities.EScheme.create(data); }
      qc.invalidateQueries({ queryKey: ['eschemes'] });
      toast.success(editing ? 'Updated' : 'Created');
      setOpen(false);
    } catch (err) {
      toast.error(err?.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await base44.entities.EScheme.delete(deleteTarget);
      qc.invalidateQueries({ queryKey: ['eschemes'] });
      toast.success('Deleted');
    } catch (err) {
      toast.error(err?.message || 'Failed to delete scheme');
    } finally {
      setDeleteTarget(null);
    }
  };

  const togglePublish = async (item) => {
    try {
      await base44.entities.EScheme.update(item.id, { is_published: !item.is_published });
      qc.invalidateQueries({ queryKey: ['eschemes'] });
    } catch (err) {
      toast.error(err?.message || 'Failed to update publish status');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => { setForm(EMPTY); setEditing(null); setOpen(true); }}><Plus className="w-4 h-4 mr-2" />Add Scheme</Button>
      </div>
      {isLoading ? <div className="text-center py-8 text-muted-foreground">Loading...</div> :
        schemes.length === 0 ? <div className="text-center py-12 text-muted-foreground"><FileStack className="w-10 h-10 mx-auto mb-3 opacity-40" /><p>No schemes yet</p></div> :
        <div className="grid gap-3">
          {schemes.map(s => (
            <div key={s.id} className="bg-card border border-border rounded-xl p-4 flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-foreground text-sm">{s.title}</p>
                  <Badge variant="secondary" className="text-xs">{s.subject}</Badge>
                  <Badge variant="outline" className="text-xs">{s.term}</Badge>
                  {s.session && <Badge variant="outline" className="text-xs">{s.session}</Badge>}
                  {!s.is_published && <Badge className="bg-amber-100 text-amber-700 border-0 text-xs">Draft</Badge>}
                </div>
                {s.description && <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{s.description}</p>}
                {sanitizeUrl(s.file_url) && <a href={sanitizeUrl(s.file_url)} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline mt-1 block">📎 File attached</a>}
              </div>
              <div className="flex gap-1 shrink-0">
                <Button size="icon" variant="ghost" onClick={() => togglePublish(s)}>
                  {s.is_published ? <Eye className="w-4 h-4 text-emerald-600" /> : <EyeOff className="w-4 h-4 text-muted-foreground" />}
                </Button>
                <Button size="icon" variant="ghost" onClick={() => { setForm({ ...EMPTY, ...s }); setEditing(s.id); setOpen(true); }}><Pencil className="w-4 h-4" /></Button>
                <Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDeleteTarget(s.id)}><Trash2 className="w-4 h-4" /></Button>
              </div>
            </div>
          ))}
        </div>
      }

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editing ? 'Edit Scheme' : 'Add E-Scheme / Syllabus'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Title *</Label><Input value={form.title} onChange={e => set('title', e.target.value)} /></div>
              <div className="space-y-1"><Label>Subject *</Label><Input value={form.subject} onChange={e => set('subject', e.target.value)} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Section</Label>
                <Select value={form.section} onValueChange={v => set('section', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All</SelectItem>
                    <SelectItem value="Primary">Primary</SelectItem>
                    <SelectItem value="Junior Secondary">JSS</SelectItem>
                    <SelectItem value="Senior Secondary">SSS</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1"><Label>Term</Label>
                <Select value={form.term} onValueChange={v => set('term', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="First Term">First Term</SelectItem>
                    <SelectItem value="Second Term">Second Term</SelectItem>
                    <SelectItem value="Third Term">Third Term</SelectItem>
                    <SelectItem value="Full Year">Full Year</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Session (e.g. 2024/2025)</Label><Input value={form.session} onChange={e => set('session', e.target.value)} placeholder="2024/2025" /></div>
              <div className="space-y-1"><Label>Class (optional)</Label>
                <Select value={form.class_id || 'none'} onValueChange={v => set('class_id', v === 'none' ? '' : v)}>
                  <SelectTrigger><SelectValue placeholder="All classes" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">All Classes</SelectItem>
                    {classes.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1"><Label>Description</Label><Input value={form.description} onChange={e => set('description', e.target.value)} /></div>
            <div className="space-y-1"><Label>Upload File</Label>
              <div className="flex items-center gap-2">
                <label className="cursor-pointer flex-1">
                  <Button variant="outline" size="sm" asChild className="w-full">
                    <span>{uploading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}{uploading ? 'Uploading...' : form.file_url ? 'Replace File' : 'Upload File'}</span>
                  </Button>
                  <input type="file" accept=".pdf,.doc,.docx" className="hidden" onChange={handleFile} />
                </label>
                {sanitizeUrl(form.file_url) && <a href={sanitizeUrl(form.file_url)} target="_blank" rel="noopener noreferrer" className="text-xs text-primary">View</a>}
              </div>
            </div>
            <div className="flex items-center justify-between">
              <Label>Published</Label>
              <Switch checked={form.is_published} onCheckedChange={v => set('is_published', v)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={handleSave} disabled={saving}>{saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}{editing ? 'Update' : 'Create'}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => { if (!v) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete E-Scheme</AlertDialogTitle>
            <AlertDialogDescription>Are you sure you want to delete this scheme?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}