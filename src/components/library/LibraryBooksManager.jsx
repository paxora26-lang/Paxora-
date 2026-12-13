import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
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
import { Plus, Pencil, Trash2, BookMarked, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { uploadPublicFile } from '@/lib/fileUpload';
import { sanitizeUrl } from '@/lib/htmlUtils';
import { AppSearchFilterBar, AppListCard } from '@/components/mobile';

const EMPTY = { title: '', author: '', isbn: '', subject: '', section: 'General', type: 'Physical', total_copies: 1, available_copies: 1, file_url: '', description: '' };

export default function LibraryBooksManager() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(/** @type {typeof EMPTY & Record<string, any>} */ (EMPTY));
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { data: books = [], isLoading } = useQuery({ queryKey: ['library-books'], queryFn: () => base44.entities.LibraryBook.list('title', 500), staleTime: 30000 });

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));
  const filtered = books.filter(b => !search || b.title?.toLowerCase().includes(search.toLowerCase()) || b.author?.toLowerCase().includes(search.toLowerCase()) || b.subject?.toLowerCase().includes(search.toLowerCase()));

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const { file_url } = await uploadPublicFile(file, { maxBytes: 2 * 1024 * 1024 });
      set('file_url', file_url);
      toast.success('File uploaded');
    } catch (err) {
      toast.error(err?.message || 'Upload failed — file storage may be temporarily unavailable.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    if (!form.title.trim() || !form.author.trim()) { toast.error('Title and author are required'); return; }
    setSaving(true);
    try {
      if (editing) { await base44.entities.LibraryBook.update(editing, form); }
      else { await base44.entities.LibraryBook.create(form); }
      qc.invalidateQueries({ queryKey: ['library-books'] });
      toast.success(editing ? 'Updated' : 'Added');
      setOpen(false);
    } catch (err) {
      toast.error(err?.message || 'Failed to save book');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await base44.entities.LibraryBook.delete(deleteTarget);
      qc.invalidateQueries({ queryKey: ['library-books'] });
      toast.success('Deleted');
    } catch (err) {
      toast.error(err?.message || 'Failed to delete book');
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <AppSearchFilterBar
          value={search}
          onChange={setSearch}
          placeholder="Search books by title, author, subject..."
          className="flex-1"
        />
        <Button onClick={() => { setForm(EMPTY); setEditing(null); setOpen(true); }} className="w-full sm:w-auto rounded-full min-h-[44px]">
          <Plus className="w-4 h-4 mr-2" />Add Book
        </Button>
      </div>

      {isLoading ? <div className="text-center py-8 text-muted-foreground">Loading...</div> :
        filtered.length === 0 ? <div className="text-center py-12 text-muted-foreground bg-card rounded-2xl border border-border"><BookMarked className="w-10 h-10 mx-auto mb-3 opacity-40" /><p>No books found</p></div> :
        <>
          <div className="md:hidden space-y-2.5">
            {filtered.map(b => (
              <AppListCard
                key={b.id}
                icon={BookMarked}
                iconBgClass="bg-primary/10 text-primary"
                title={b.title}
                subtitle={[b.author, b.subject || 'General', b.type].filter(Boolean).join(' · ')}
                meta={b.isbn ? `ISBN: ${b.isbn}` : undefined}
                rightValue={`${b.available_copies}/${b.total_copies}`}
                rightMeta="Available"
                actions={
                  <>
                    <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full" aria-label={`Edit ${b.title}`} onClick={() => { setForm({ ...EMPTY, ...b }); setEditing(b.id); setOpen(true); }}>
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full text-destructive" aria-label={`Delete ${b.title}`} onClick={() => setDeleteTarget(b.id)}>
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </>
                }
              />
            ))}
          </div>

          <div className="hidden md:block bg-card border border-border rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 border-b border-border">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold text-foreground">Title</th>
                    <th className="text-left px-4 py-3 font-semibold text-foreground">Author</th>
                    <th className="text-left px-4 py-3 font-semibold text-foreground">Subject</th>
                    <th className="text-left px-4 py-3 font-semibold text-foreground">Type</th>
                    <th className="text-left px-4 py-3 font-semibold text-foreground">Copies</th>
                    <th className="text-right px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(b => (
                    <tr key={b.id} className="border-t border-border hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{b.title}</p>
                        {b.isbn && <p className="text-xs text-muted-foreground">ISBN: {b.isbn}</p>}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{b.author}</td>
                      <td className="px-4 py-3"><Badge variant="secondary" className="text-xs">{b.subject || '—'}</Badge></td>
                      <td className="px-4 py-3"><Badge variant={b.type === 'Digital' ? 'default' : 'outline'} className="text-xs">{b.type}</Badge></td>
                      <td className="px-4 py-3 tabular-nums">
                        <span className={`text-sm font-medium ${b.available_copies === 0 ? 'text-destructive' : 'text-emerald-600'}`}>{b.available_copies}</span>
                        <span className="text-muted-foreground text-xs">/{b.total_copies}</span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1">
                          <Button size="icon" variant="ghost" onClick={() => { setForm({ ...EMPTY, ...b }); setEditing(b.id); setOpen(true); }}><Pencil className="w-4 h-4" /></Button>
                          <Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDeleteTarget(b.id)}><Trash2 className="w-4 h-4" /></Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      }

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editing ? 'Edit Book' : 'Add Book'}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Title *</Label><Input value={form.title} onChange={e => set('title', e.target.value)} /></div>
              <div className="space-y-1"><Label>Author *</Label><Input value={form.author} onChange={e => set('author', e.target.value)} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Subject/Category</Label><Input value={form.subject} onChange={e => set('subject', e.target.value)} /></div>
              <div className="space-y-1"><Label>ISBN</Label><Input value={form.isbn} onChange={e => set('isbn', e.target.value)} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Type</Label>
                <Select value={form.type} onValueChange={v => set('type', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="Physical">Physical</SelectItem><SelectItem value="Digital">Digital</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-1"><Label>Section</Label>
                <Select value={form.section} onValueChange={v => set('section', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="General">General</SelectItem>
                    <SelectItem value="Primary">Primary</SelectItem>
                    <SelectItem value="Junior Secondary">JSS</SelectItem>
                    <SelectItem value="Senior Secondary">SSS</SelectItem>
                    <SelectItem value="Staff">Staff</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Total Copies</Label><Input type="number" min="0" value={form.total_copies} onChange={e => set('total_copies', Number(e.target.value))} /></div>
              <div className="space-y-1"><Label>Available Copies</Label><Input type="number" min="0" value={form.available_copies} onChange={e => set('available_copies', Number(e.target.value))} /></div>
            </div>
            {form.type === 'Digital' && (
              <div className="space-y-1"><Label>Upload Digital File</Label>
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer flex-1">
                    <Button variant="outline" size="sm" asChild className="w-full">
                      <span>{uploading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}{uploading ? 'Uploading...' : form.file_url ? 'Replace' : 'Upload'}</span>
                    </Button>
                    <input type="file" accept=".pdf,.epub" className="hidden" onChange={handleFile} />
                  </label>
                  {sanitizeUrl(form.file_url) && <a href={sanitizeUrl(form.file_url)} target="_blank" rel="noopener noreferrer" className="text-xs text-primary">View</a>}
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={handleSave} disabled={saving}>{saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}{editing ? 'Update' : 'Add Book'}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => { if (!v) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Book</AlertDialogTitle>
            <AlertDialogDescription>Are you sure you want to delete this book? This action cannot be undone.</AlertDialogDescription>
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