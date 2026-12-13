import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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
import { Plus, Pencil, Trash2, LayoutTemplate, Loader2, Star } from 'lucide-react';
import { toast } from 'sonner';

const TYPES = [
  { value: 'id_card_student', label: 'Student ID Card' },
  { value: 'id_card_staff', label: 'Staff ID Card' },
  { value: 'certificate_achievement', label: 'Achievement Certificate' },
  { value: 'certificate_best_student', label: 'Best Student Certificate' },
  { value: 'testimonial', label: 'Testimonial' },
  { value: 'award', label: 'General Award' },
];

const EMPTY = {
  name: '', type: 'id_card_student',
  bg_color: '#1a3c6e', accent_color: '#f5a623', text_color: '#ffffff',
  header_text: '', footer_text: '', show_logo: true, show_passport: true, show_barcode: false, is_default: false
};

export default function TemplateManager() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(/** @type {typeof EMPTY & Record<string, any>} */ (EMPTY));
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { data: templates = [], isLoading } = useQuery({ queryKey: ['card-templates'], queryFn: () => base44.entities.CardTemplate.list('name', 200), staleTime: 30000 });

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const handleSave = async () => {
    if (!form.name.trim()) { toast.error('Template name is required'); return; }
    setSaving(true);
    try {
      if (editing) { await base44.entities.CardTemplate.update(editing, form); }
      else { await base44.entities.CardTemplate.create(form); }
      qc.invalidateQueries({ queryKey: ['card-templates'] });
      toast.success(editing ? 'Template updated' : 'Template created');
      setOpen(false);
    } catch (err) {
      toast.error(err?.message || 'Failed to save template');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await base44.entities.CardTemplate.delete(deleteTarget);
      qc.invalidateQueries({ queryKey: ['card-templates'] });
      toast.success('Deleted');
    } catch (err) {
      toast.error(err?.message || 'Failed to delete template');
    } finally {
      setDeleteTarget(null);
    }
  };

  const setDefault = async (template) => {
    try {
      const sameType = templates.filter(t => t.type === template.type && t.id !== template.id && t.is_default);
      await Promise.all(sameType.map(t => base44.entities.CardTemplate.update(t.id, { is_default: false })));
      await base44.entities.CardTemplate.update(template.id, { is_default: true });
      qc.invalidateQueries({ queryKey: ['card-templates'] });
      toast.success('Set as default');
    } catch (err) {
      toast.error(err?.message || 'Failed to set default template');
    }
  };

  const getTypeLabel = (v) => TYPES.find(t => t.value === v)?.label || v;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-semibold text-foreground">Card & Certificate Templates</p>
          <p className="text-xs text-muted-foreground">Create and manage templates for ID cards and certificates</p>
        </div>
        <Button onClick={() => { setForm(EMPTY); setEditing(null); setOpen(true); }}><Plus className="w-4 h-4 mr-2" />New Template</Button>
      </div>

      {isLoading ? <div className="text-center py-8 text-muted-foreground">Loading...</div> :
        templates.length === 0 ? <div className="text-center py-12 text-muted-foreground"><LayoutTemplate className="w-10 h-10 mx-auto mb-3 opacity-40" /><p>No templates yet. Create your first template.</p></div> :
        <div className="grid gap-3">
          {templates.map(t => (
            <div key={t.id} className="bg-card border border-border rounded-xl p-4 flex items-center gap-4">
              {/* Color swatch */}
              <div className="shrink-0 flex gap-1">
                <div className="w-8 h-8 rounded-lg border border-border" style={{ background: t.bg_color }} />
                <div className="w-4 h-8 rounded-lg border border-border" style={{ background: t.accent_color }} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-foreground text-sm">{t.name}</p>
                  <Badge variant="secondary" className="text-xs">{getTypeLabel(t.type)}</Badge>
                  {t.is_default && <Badge className="bg-primary/10 text-primary border-primary/20 text-xs"><Star className="w-3 h-3 mr-1" />Default</Badge>}
                </div>
                {t.header_text && <p className="text-xs text-muted-foreground mt-0.5 truncate">Header: {t.header_text}</p>}
              </div>
              <div className="flex gap-1 shrink-0">
                {!t.is_default && <Button size="icon" variant="ghost" title="Set as default" onClick={() => setDefault(t)}><Star className="w-4 h-4 text-muted-foreground" /></Button>}
                <Button size="icon" variant="ghost" onClick={() => { setForm({ ...EMPTY, ...t }); setEditing(t.id); setOpen(true); }}><Pencil className="w-4 h-4" /></Button>
                <Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDeleteTarget(t.id)}><Trash2 className="w-4 h-4" /></Button>
              </div>
            </div>
          ))}
        </div>
      }

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editing ? 'Edit Template' : 'New Template'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Template Name *</Label><Input value={form.name} onChange={e => set('name', e.target.value)} /></div>
              <div className="space-y-1"><Label>Type</Label>
                <Select value={form.type} onValueChange={v => set('type', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1"><Label>Background</Label><div className="flex items-center gap-2"><input type="color" value={form.bg_color} onChange={e => set('bg_color', e.target.value)} className="w-10 h-8 rounded cursor-pointer border border-border" /><Input value={form.bg_color} onChange={e => set('bg_color', e.target.value)} className="text-xs" /></div></div>
              <div className="space-y-1"><Label>Accent</Label><div className="flex items-center gap-2"><input type="color" value={form.accent_color} onChange={e => set('accent_color', e.target.value)} className="w-10 h-8 rounded cursor-pointer border border-border" /><Input value={form.accent_color} onChange={e => set('accent_color', e.target.value)} className="text-xs" /></div></div>
              <div className="space-y-1"><Label>Text</Label><div className="flex items-center gap-2"><input type="color" value={form.text_color} onChange={e => set('text_color', e.target.value)} className="w-10 h-8 rounded cursor-pointer border border-border" /><Input value={form.text_color} onChange={e => set('text_color', e.target.value)} className="text-xs" /></div></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Header Text (override)</Label><Input value={form.header_text} onChange={e => set('header_text', e.target.value)} placeholder="Leave blank to use school name" /></div>
              <div className="space-y-1"><Label>Footer Text</Label><Input value={form.footer_text} onChange={e => set('footer_text', e.target.value)} placeholder="e.g. Valid for current session" /></div>
            </div>
            <div className="flex gap-6 flex-wrap">
              <div className="flex items-center gap-2"><Switch checked={form.show_logo} onCheckedChange={v => set('show_logo', v)} /><Label>Show Logo</Label></div>
              <div className="flex items-center gap-2"><Switch checked={form.show_passport} onCheckedChange={v => set('show_passport', v)} /><Label>Show Passport</Label></div>
              <div className="flex items-center gap-2"><Switch checked={form.is_default} onCheckedChange={v => set('is_default', v)} /><Label>Set as Default</Label></div>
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
            <AlertDialogTitle>Delete Template</AlertDialogTitle>
            <AlertDialogDescription>Are you sure you want to delete this template?</AlertDialogDescription>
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