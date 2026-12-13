import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Plus, Pencil, Trash2, Package } from 'lucide-react';
import { toast } from 'sonner';
import { format, isValid, parseISO } from 'date-fns';
import PageHeader from '@/components/shared/PageHeader';
import { AppListCard } from '@/components/mobile';

function formatInventoryDate(val) {
  if (!val) return '—';
  const d = typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val) ? parseISO(val) : new Date(val);
  return isValid(d) ? format(d, 'MMM d, yyyy') : '—';
}

const EMPTY = { item_name: '', quantity: '', description: '', date: '' };

export default function AdminInventory() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data: inventory = [], isLoading } = useQuery({
    queryKey: ['inventory'],
    queryFn: () => base44.entities.Inventory.list('-created_date'),
  });

  const openAdd = () => { setForm(EMPTY); setEditItem(null); setShowForm(true); };
  const openEdit = (item) => { setForm({ item_name: item.item_name, quantity: item.quantity, description: item.description || '', date: item.date || '' }); setEditItem(item); setShowForm(true); };

  const handleSave = async (e) => {
    e.preventDefault();
    const qty = Number(form.quantity);
    if (!form.item_name.trim() || form.quantity === '' || !Number.isFinite(qty) || qty < 0) {
      toast.error('Item name and a valid non-negative quantity are required');
      return;
    }
    setSaving(true);
    try {
      const data = { ...form, item_name: form.item_name.trim(), quantity: qty };
      if (editItem) await base44.entities.Inventory.update(editItem.id, data);
      else await base44.entities.Inventory.create(data);
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      toast.success(editItem ? 'Item updated' : 'Item added');
      setShowForm(false);
    } catch (err) {
      toast.error(err?.message || 'Failed to save item');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await base44.entities.Inventory.delete(deleteTarget.id);
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      toast.success('Item deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to delete item');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Inventory" subtitle="Manage school inventory items"
        actions={<Button onClick={openAdd}><Plus className="w-4 h-4 mr-2" />Add Item</Button>}
      />

      {isLoading ? (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-16 rounded-2xl border border-border bg-card animate-pulse" />
          ))}
        </div>
      ) : inventory.length === 0 ? (
        <div className="bg-card rounded-2xl border border-border p-12 text-center">
          <Package className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No inventory items yet. Add one to get started.</p>
        </div>
      ) : (
        <>
          <div className="md:hidden space-y-2">
            {inventory.map(item => (
              <AppListCard
                key={item.id}
                icon={Package}
                iconBgClass="bg-primary/10 text-primary"
                title={item.item_name}
                subtitle={[item.description, formatInventoryDate(item.date)].filter(Boolean).join(' · ') || 'No notes'}
                rightValue={String(item.quantity)}
                statusText={item.quantity <= 5 ? 'Low Stock' : 'In Stock'}
                statusTone={item.quantity <= 5 ? 'error' : 'success'}
                actions={
                  <>
                    <Button size="icon" variant="ghost" aria-label={`Edit ${item.item_name}`} onClick={() => openEdit(item)}><Pencil className="w-4 h-4" /></Button>
                    <Button size="icon" variant="ghost" className="text-destructive" aria-label={`Delete ${item.item_name}`} onClick={() => setDeleteTarget(item)}><Trash2 className="w-4 h-4" /></Button>
                  </>
                }
              />
            ))}
          </div>

          <div className="hidden md:block bg-card rounded-2xl border border-border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item Name</TableHead>
                  <TableHead>Quantity</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inventory.map(item => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.item_name}</TableCell>
                    <TableCell>
                      <span className={`px-2 py-0.5 rounded text-sm font-semibold tabular-nums ${item.quantity <= 5 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                        {item.quantity}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{item.description || '—'}</TableCell>
                    <TableCell className="text-muted-foreground">{formatInventoryDate(item.date)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => openEdit(item)}><Pencil className="w-4 h-4" /></Button>
                        <Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDeleteTarget(item)}><Trash2 className="w-4 h-4" /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editItem ? 'Edit Item' : 'Add Inventory Item'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-2">
              <Label>Item Name *</Label>
              <Input value={form.item_name} onChange={e => setForm(p => ({ ...p, item_name: e.target.value }))} placeholder="e.g. Whiteboard Markers" />
            </div>
            <div className="space-y-2">
              <Label>Quantity *</Label>
              <Input type="number" min="0" value={form.quantity} onChange={e => setForm(p => ({ ...p, quantity: e.target.value }))} placeholder="0" />
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Input value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} placeholder="Optional description" />
            </div>
            <div className="space-y-2">
              <Label>Date</Label>
              <Input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? 'Saving...' : editItem ? 'Update Item' : 'Add Item'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete inventory item?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.item_name}</strong>? This action cannot be undone.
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