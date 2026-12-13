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
import { Badge } from '@/components/ui/badge';
import { CalendarDays, Plus, Pencil, Trash2, CheckCircle2, Loader2, Star } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/shared/PageHeader';

const EMPTY = { name: '', is_active: false, next_term_fees: '', resumption_date: '' };

// Defined OUTSIDE the parent component to prevent re-mounting on every keystroke
function SessionForm({ data, onChange, onSubmit, onCancel, saving }) {
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label>Session Name *</Label>
        <Input
          placeholder="e.g. 2025/2026"
          value={data.name}
          onChange={e => onChange('name', e.target.value)}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Next Term Fees</Label>
          <Input
            type="text"
            placeholder="e.g. Fifty Thousand Naira (₦50,000)"
            value={data.next_term_fees}
            onChange={e => onChange('next_term_fees', e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>Resumption Date</Label>
          <Input
            type="date"
            value={data.resumption_date}
            onChange={e => onChange('resumption_date', e.target.value)}
          />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
          Save
        </Button>
      </div>
    </form>
  );
}

export default function ManageSessions() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editSession, setEditSession] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [activating, setActivating] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => base44.entities.Session.list('name', 100),
    staleTime: 0,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['sessions'] });

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { toast.error('Session name is required'); return; }
    setSaving(true);
    try {
      await base44.entities.Session.create({
        name: form.name.trim(),
        is_active: form.is_active,
        next_term_fees: form.next_term_fees || null,
        resumption_date: form.resumption_date || null,
      });
      invalidate();
      toast.success('Session created');
      setForm(EMPTY);
      setShowForm(false);
    } catch (err) {
      toast.error(err?.message || 'Failed to create session');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editSession.name.trim()) { toast.error('Session name is required'); return; }
    setSaving(true);
    try {
      await base44.entities.Session.update(editSession.id, {
        name: editSession.name.trim(),
        is_active: editSession.is_active,
        next_term_fees: editSession.next_term_fees || null,
        resumption_date: editSession.resumption_date || null,
      });
      invalidate();
      toast.success('Session updated');
      setEditSession(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to update session');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await base44.entities.Session.delete(deleteTarget.id);
      invalidate();
      toast.success('Session deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to delete session');
    } finally {
      setDeleting(false);
    }
  };

  const handleSetActive = async (session) => {
    setActivating(session.id);
    try {
      await Promise.all(sessions.filter(s => s.is_active && s.id !== session.id).map(s =>
        base44.entities.Session.update(s.id, { is_active: false })
      ));
      await base44.entities.Session.update(session.id, { is_active: true });
      invalidate();
      toast.success(`"${session.name}" is now the active session`);
    } catch (err) {
      toast.error(err?.message || 'Failed to set active session');
    } finally {
      setActivating(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Academic Sessions" subtitle="Manage academic sessions — the active session is used system-wide"
        actions={
          <Button onClick={() => { setForm(EMPTY); setShowForm(true); }}>
            <Plus className="w-4 h-4 mr-2" /> Add Session
          </Button>
        }
      />

      {showForm && (
        <Card>
          <CardHeader><CardTitle className="text-base">New Session</CardTitle></CardHeader>
          <CardContent>
            <SessionForm
              data={form}
              onChange={(key, val) => setForm(p => ({ ...p, [key]: val }))}
              onSubmit={handleCreate}
              onCancel={() => setShowForm(false)}
              saving={saving}
            />
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <div className="p-8 text-center text-muted-foreground">Loading...</div>
      ) : sessions.length === 0 ? (
        <div className="p-12 text-center bg-card rounded-2xl border border-border">
          <CalendarDays className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No sessions yet. Add your first academic session.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {[...sessions].sort((a, b) => (b.name || '').localeCompare(a.name || '')).map(s => (
            <Card key={s.id} className={`rounded-2xl ${s.is_active ? 'border-primary/60 bg-primary/[0.02]' : ''}`}>
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-semibold text-foreground">{s.name}</p>
                    {s.is_active && <Badge className="bg-primary text-primary-foreground text-xs">Active</Badge>}
                  </div>
                  {(s.next_term_fees || s.resumption_date) && (
                    <p className="mt-1 text-xs text-muted-foreground truncate">
                      {[
                        s.next_term_fees ? `Next term fees: ${s.next_term_fees}` : null,
                        s.resumption_date ? `Resumption: ${s.resumption_date}` : null,
                      ].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!s.is_active && (
                    <Button size="sm" variant="outline" className="rounded-full text-primary border-primary/30 hover:bg-primary/5" onClick={() => handleSetActive(s)} disabled={activating === s.id}>
                      {activating === s.id ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Star className="w-3 h-3 mr-1" />}
                      Set Active
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setEditSession({ ...s })}>
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <Button size="icon" variant="ghost" className="text-destructive" aria-label={`Delete ${s.name}`} onClick={() => setDeleteTarget(s)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!editSession} onOpenChange={() => setEditSession(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Edit Session</DialogTitle></DialogHeader>
          {editSession && (
            <SessionForm
              data={editSession}
              onChange={(key, val) => setEditSession(p => ({ ...p, [key]: val }))}
              onSubmit={handleUpdate}
              onCancel={() => setEditSession(null)}
              saving={saving}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete session?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete session <strong>{deleteTarget?.name}</strong>? This cannot be undone.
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