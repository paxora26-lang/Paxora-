import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { apiFetch } from '@/lib/apiClient';
import { usePlatformAuth } from '@/lib/platformAuth.jsx';
import { hasPermission, ROLE_LABELS, ROLE_COLORS, PLATFORM_ROLES } from '@/lib/platformPermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Plus, Trash2, Loader2, AlertCircle, KeyRound, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import ChangePasswordDialog from '@/components/superadmin/ChangePasswordDialog';
import PageHeader from '@/components/shared/PageHeader';

export default function PlatformAdminManagement() {
  const { platformUser } = usePlatformAuth();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ full_name: '', email: '', password: '', role: 'PLATFORM_ADMIN' });
  const [creating, setCreating] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ role: '', status: '' });
  const [updating, setUpdating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState(null);

  const canManage = hasPermission(platformUser?.role, 'admins.create');

  const { data: admins = [], isLoading, error } = useQuery({
    queryKey: ['platform-admins'],
    queryFn: async () => {
      const all = await superAdmin.entities.PlatformAdmin.list('-created_date', 500);
      // Never expose password hashes to the UI
      return (all || []).map(a => {
        const { password, ...safe } = a;
        return safe;
      });
    },
    staleTime: 0,
  });

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!createForm.full_name.trim() || !createForm.email.trim() || !createForm.password) {
      toast.error('Please fill all required fields');
      return;
    }
    if (createForm.password.length < 8) {
      toast.error('Password must be at least 8 characters');
      return;
    }
    setCreating(true);
    try {
      await apiFetch('/api/admin/superadmin/admins', {
        method: 'POST',
        body: JSON.stringify({
          email: createForm.email.trim().toLowerCase(),
          password: createForm.password,
          full_name: createForm.full_name.trim(),
          role: createForm.role,
        }),
      });
      toast.success('Admin created: ' + createForm.email.trim());
      setShowCreate(false);
      setCreateForm({ full_name: '', email: '', password: '', role: 'PLATFORM_ADMIN' });
      queryClient.invalidateQueries({ queryKey: ['platform-admins'] });
    } catch (err) {
      toast.error(err.message || 'Failed to create admin');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdate = async () => {
    if (!editTarget) return;
    setUpdating(true);
    try {
      await superAdmin.entities.PlatformAdmin.update(editTarget.id, {
        role: editForm.role,
        status: editForm.status,
      });
      toast.success('Admin updated');
      setEditTarget(null);
      queryClient.invalidateQueries({ queryKey: ['platform-admins'] });
    } catch (err) {
      toast.error(err.message || 'Failed to update admin');
    } finally {
      setUpdating(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await superAdmin.entities.PlatformAdmin.delete(deleteTarget.id);
      toast.success('Admin deleted');
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ['platform-admins'] });
    } catch (err) {
      toast.error(err.message || 'Failed to delete admin');
    } finally {
      setDeleting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 text-primary animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <AlertCircle className="w-8 h-8 text-destructive mb-3" />
        <p className="text-sm text-muted-foreground">{error.message}</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <PageHeader title="Platform Admins" subtitle="Manage platform administrator accounts and roles"
        actions={canManage && (
          <Button onClick={() => setShowCreate(true)} className="w-full sm:w-auto rounded-full min-h-[42px] px-5">
            <Plus className="w-4 h-4 mr-2" />
            Add Admin
          </Button>
        )}
      />

      {/* Mobile card list */}
      <div className="md:hidden space-y-3">
        {admins.length === 0 ? (
          <div className="bg-card rounded-2xl border border-border p-8 text-center text-sm text-muted-foreground">
            No platform admins found.
          </div>
        ) : (
          admins.map((admin) => (
            <div key={admin.id} className="bg-card rounded-2xl border border-border p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm text-foreground truncate">{admin.full_name}</p>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">{admin.email}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {ROLE_LABELS[admin.role] || admin.role} ·{' '}
                    <span className={admin.status === 'active' ? 'text-emerald-600 font-medium' : admin.status === 'suspended' ? 'text-amber-600 font-medium' : 'text-muted-foreground'}>
                      {admin.status}
                    </span>
                  </p>
                </div>
              </div>
              {canManage && (
                <div className="flex items-center gap-2 pt-2 border-t border-border">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 rounded-full min-h-[38px]"
                    onClick={() => setPasswordTarget(admin)}
                  >
                    <KeyRound className="w-3.5 h-3.5 mr-1.5" />
                    Password
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 rounded-full min-h-[38px]"
                    onClick={() => {
                      setEditTarget(admin);
                      setEditForm({ role: admin.role, status: admin.status });
                    }}
                  >
                    Edit
                  </Button>
                  {admin.id !== platformUser.id && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="rounded-full min-h-[38px] px-3"
                      aria-label={`Delete ${admin.full_name}`}
                      onClick={() => setDeleteTarget(admin)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <Card className="hidden md:block">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left p-4 font-medium text-muted-foreground">Name</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Email</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Role</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Status</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Last Login</th>
                  {canManage && <th className="text-right p-4 font-medium text-muted-foreground">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {admins.map((admin) => (
                  <tr key={admin.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                    <td className="p-4 font-medium text-foreground">{admin.full_name}</td>
                    <td className="p-4 text-muted-foreground">{admin.email}</td>
                    <td className="p-4">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${ROLE_COLORS[admin.role] || 'bg-slate-100 text-slate-700'}`}>
                        {ROLE_LABELS[admin.role] || admin.role}
                      </span>
                    </td>
                    <td className="p-4">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                        admin.status === 'active' ? 'bg-emerald-100 text-emerald-700' :
                        admin.status === 'suspended' ? 'bg-amber-100 text-amber-700' :
                        'bg-slate-100 text-slate-500'
                      }`}>
                        {admin.status}
                      </span>
                    </td>
                    <td className="p-4 text-xs text-muted-foreground">
                      {admin.last_login ? new Date(admin.last_login).toLocaleString() : 'Never'}
                    </td>
                    {canManage && (
                      <td className="p-4 text-right">
                        <div className="flex justify-end gap-2">
                           <Button
                             size="sm"
                             variant="outline"
                             onClick={() => setPasswordTarget(admin)}
                           >
                             <KeyRound className="w-3.5 h-3.5" />
                           </Button>
                           <Button
                             size="sm"
                             variant="outline"
                             onClick={() => {
                               setEditTarget(admin);
                               setEditForm({ role: admin.role, status: admin.status });
                             }}
                           >
                             Edit
                           </Button>
                           {admin.id !== platformUser.id && (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => setDeleteTarget(admin)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {admins.length === 0 && (
                  <tr>
                    <td colSpan={canManage ? 6 : 5} className="p-8 text-center text-muted-foreground">
                      No platform admins found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Create Admin Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Platform Admin</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-2">
              <Label>Full Name *</Label>
              <Input
                value={createForm.full_name}
                onChange={(e) => setCreateForm(p => ({ ...p, full_name: e.target.value }))}
                placeholder="Enter full name"
              />
            </div>
            <div className="space-y-2">
              <Label>Email *</Label>
              <Input
                type="email"
                value={createForm.email}
                onChange={(e) => setCreateForm(p => ({ ...p, email: e.target.value }))}
                placeholder="admin@platform.com"
              />
            </div>
            <div className="space-y-2">
              <Label>Password * <span className="text-xs text-muted-foreground">(min 8 characters)</span></Label>
              <Input
                type="password"
                value={createForm.password}
                onChange={(e) => setCreateForm(p => ({ ...p, password: e.target.value }))}
                placeholder="Set a strong password"
              />
            </div>
            <div className="space-y-2">
              <Label>Role *</Label>
              <Select
                value={createForm.role}
                onValueChange={(v) => setCreateForm(p => ({ ...p, role: v }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.values(PLATFORM_ROLES).map(role => (
                    <SelectItem key={role} value={role}>{ROLE_LABELS[role]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button type="submit" disabled={creating}>
                {creating && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Create Admin
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Admin Dialog */}
      <Dialog open={!!editTarget} onOpenChange={(v) => { if (!v) setEditTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Admin: {editTarget?.full_name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Role</Label>
              <Select
                value={editForm.role}
                onValueChange={(v) => setEditForm(p => ({ ...p, role: v }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.values(PLATFORM_ROLES).map(role => (
                    <SelectItem key={role} value={role}>{ROLE_LABELS[role]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select
                value={editForm.status}
                onValueChange={(v) => setEditForm(p => ({ ...p, status: v }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="suspended">Suspended</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button>
              <Button onClick={handleUpdate} disabled={updating}>
                {updating && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Save Changes
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteTarget} onOpenChange={(v) => { if (!v) setDeleteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Admin?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to delete <strong>{deleteTarget?.full_name}</strong> ({deleteTarget?.email})?
            This action cannot be undone.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Change / Reset Password Dialog */}
      <ChangePasswordDialog
        open={!!passwordTarget}
        onOpenChange={(v) => { if (!v) setPasswordTarget(null); }}
        targetAdmin={passwordTarget}
        mode={passwordTarget?.id === platformUser?.id ? 'self' : 'reset'}
      />
    </div>
  );
}