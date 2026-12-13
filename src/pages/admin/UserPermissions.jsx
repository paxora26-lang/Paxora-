import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { supabaseCount } from '@/lib/supabaseClientRead';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Users, KeyRound, Shield, Loader2, CheckCircle2 } from 'lucide-react';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerFooter } from '@/components/ui/drawer';
import { AppSearchFilterBar } from '@/components/mobile';
import { toast } from 'sonner';
import {
  STAFF_ROLE_LABELS, STAFF_ROLE_ORDER, ROLE_LABELS,
  ACCOUNT_STATUS_LABELS, ACCOUNT_STATUS_COLORS, isAccountBlocked,
} from '@/lib/permissions';
import PageHeader from '@/components/shared/PageHeader';
import Paginator from '@/components/ui/Pagination';
import { apiFetch } from '@/lib/apiClient';

const PER_PAGE = 25;

export default function UserPermissions() {
  const { currentUser } = useSchoolAuth();
  const schoolId = currentUser?.school_id;
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editForm, setEditForm] = useState({ staff_role: '', account_status: '' });
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(null);

  const debouncedSearch = useDebouncedValue(search, 300);
  useEffect(() => { setPage(1); }, [debouncedSearch, filterRole, filterStatus]);

  const activeFilterCount = (filterRole !== 'all' ? 1 : 0) + (filterStatus !== 'all' ? 1 : 0);

  const { data: userPage, isLoading } = useQuery({
    queryKey: ['school-users-permissions', schoolId || 'none', page, debouncedSearch, filterRole, filterStatus],
    queryFn: () => {
      /** @type {import('@/types/base44').EntityFilter} */
      const filter = {};
      if (filterRole !== 'all') filter.role = filterRole;
      if (filterStatus !== 'all') filter.account_status = filterStatus;
      return base44.entities.SchoolUser.listPaginated({
        filter,
        sort: 'full_name',
        page,
        perPage: PER_PAGE,
        search: debouncedSearch,
        searchFields: ['full_name', 'login_id'],
      });
    },
    enabled: !!schoolId,
    staleTime: 30000,
    placeholderData: keepPreviousData,
  });

  const { data: stats = { total: 0, active: 0, suspended: 0, disabled: 0, admins: 0, staff: 0, students: 0, parents: 0 } } = useQuery({
    queryKey: ['school-users-permissions-stats', schoolId || 'none'],
    queryFn: async () => {
      const [total, active, suspended, disabled, admins, staff, students, parents] = await Promise.all([
        supabaseCount('SchoolUser', { schoolId }),
        supabaseCount('SchoolUser', { schoolId, filter: { account_status: 'active' } }),
        supabaseCount('SchoolUser', { schoolId, filter: { account_status: 'suspended' } }),
        supabaseCount('SchoolUser', { schoolId, filter: { account_status: 'disabled' } }),
        supabaseCount('SchoolUser', { schoolId, filter: { role: 'admin' } }),
        supabaseCount('SchoolUser', { schoolId, filter: { role: 'staff' } }),
        supabaseCount('SchoolUser', { schoolId, filter: { role: 'student' } }),
        supabaseCount('SchoolUser', { schoolId, filter: { role: 'parent' } }),
      ]);
      return { total, active, suspended, disabled, admins, staff, students, parents };
    },
    enabled: !!schoolId,
    staleTime: 30000,
  });

  const filtered = userPage?.records || [];
  const totalUsers = userPage?.total ?? 0;

  const openEdit = (user) => {
    setEditing(user);
    setEditForm({ staff_role: user.staff_role || '', account_status: user.account_status || 'active' });
  };

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const updates = {};
      if (editForm.staff_role !== (editing.staff_role || '')) {
        updates.staff_role = editForm.staff_role || null;
      }
      if (editForm.account_status !== (editing.account_status || 'active')) {
        updates.account_status = editForm.account_status;
      }

      if (Object.keys(updates).length === 0) {
        toast.info('No changes to save');
        setSaving(false);
        setEditing(null);
        return;
      }

      await apiFetch(`/api/admin/users/${encodeURIComponent(editing.id)}/role`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });

      toast.success(`${editing.full_name} updated successfully`);
      queryClient.invalidateQueries({ queryKey: ['school-users-permissions'] });
      setEditing(null);
    } catch (err) {
      toast.error(`Failed to update: ${err?.message || 'Unknown error'}`);
    }
    setSaving(false);
  };

  const handleResetPassword = async (user) => {
    const newPassword = Math.random().toString(36).slice(-8) + 'A1!';
    setResetting(user.id);
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(user.id)}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: newPassword }),
      });
      toast.success(`Password reset for ${user.full_name}. New password: ${newPassword}`, { duration: 10000 });
      queryClient.invalidateQueries({ queryKey: ['school-users-permissions'] });
    } catch (err) {
      toast.error(`Failed to reset password: ${err?.message}`);
    }
    setResetting(null);
  };

  const handleQuickStatus = async (user, newStatus) => {
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(user.id)}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ account_status: newStatus }),
      });
      toast.success(`${user.full_name} ${newStatus === 'active' ? 'activated' : newStatus === 'suspended' ? 'suspended' : newStatus === 'disabled' ? 'disabled' : 'updated'}`);
      queryClient.invalidateQueries({ queryKey: ['school-users-permissions'] });
    } catch (err) {
      toast.error(`Failed: ${err?.message}`);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <PageHeader title="User Permissions" subtitle="Manage staff roles, account statuses, and passwords for your school." />

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        <StatPill label="Total" value={stats.total} />
        <StatPill label="Active" value={stats.active} tone="emerald" />
        <StatPill label="Suspended" value={stats.suspended} tone="amber" />
        <StatPill label="Disabled" value={stats.disabled} tone="red" />
        <StatPill label="Admins" value={stats.admins} />
        <StatPill label="Staff" value={stats.staff} />
        <StatPill label="Students" value={stats.students} />
        <StatPill label="Parents" value={stats.parents} />
      </div>

      {/* Mobile Search + Filter Drawer Trigger */}
      <div className="md:hidden">
        <AppSearchFilterBar
          value={search}
          onChange={setSearch}
          placeholder="Search by name or login ID..."
          onFilterClick={() => setFilterDrawerOpen(true)}
          activeFilterCount={activeFilterCount}
          filterLabel="Filter users"
        />
      </div>

      {/* Desktop Filters */}
      <div className="hidden md:flex flex-row gap-3 items-center">
        <AppSearchFilterBar
          value={search}
          onChange={setSearch}
          placeholder="Search by name or login ID..."
          className="flex-1"
        />
        <Select value={filterRole} onValueChange={setFilterRole}>
          <SelectTrigger className="w-40 min-h-[44px]"><SelectValue placeholder="All roles" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Roles</SelectItem>
            <SelectItem value="admin">Admins</SelectItem>
            <SelectItem value="staff">Staff</SelectItem>
            <SelectItem value="student">Students</SelectItem>
            <SelectItem value="parent">Parents</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className="w-40 min-h-[44px]"><SelectValue placeholder="All statuses" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
            <SelectItem value="disabled">Disabled</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Mobile Cards & Desktop Table */}
      {isLoading ? (
        <div className="bg-card rounded-2xl border border-border p-8 text-center text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />Loading users...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-card rounded-2xl border border-border text-center py-12">
          <Users className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">No users found.</p>
        </div>
      ) : (
        <>
          <div className="md:hidden space-y-2.5">
            {filtered.map((user) => {
              const isSelf = user.id === currentUser?.id;
              const staffSubRole = user.role === 'staff' || user.role === 'admin'
                ? (STAFF_ROLE_LABELS[user.staff_role] || (user.role === 'admin' ? null : 'Teacher'))
                : null;
              const statusTone = user.account_status === 'active'
                ? 'text-emerald-600'
                : user.account_status === 'suspended'
                  ? 'text-amber-600'
                  : 'text-red-600';
              return (
                <div key={user.id} className="bg-card rounded-2xl border border-border p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-foreground truncate">{user.full_name}</p>
                      <p className="text-xs text-muted-foreground font-mono truncate">{user.login_id}</p>
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        {[ROLE_LABELS[user.role] || user.role, staffSubRole].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${statusTone}`}>
                      {ACCOUNT_STATUS_LABELS[user.account_status] || user.account_status}
                    </span>
                  </div>

                  {!isSelf ? (
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-border flex-wrap">
                      {user.role !== 'admin' && (
                        <Button size="sm" variant="outline" className="h-9 rounded-full px-3 text-xs" onClick={() => openEdit(user)}>
                          <Shield className="w-3.5 h-3.5 mr-1" />Role
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 rounded-full px-3 text-xs"
                        onClick={() => handleResetPassword(user)}
                        disabled={resetting === user.id}
                      >
                        {resetting === user.id ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <KeyRound className="w-3.5 h-3.5 mr-1" />}
                        Reset
                      </Button>
                      {user.account_status === 'active' ? (
                        <Button size="sm" variant="outline" className="h-9 rounded-full px-3 text-xs text-amber-600 border-amber-200" onClick={() => handleQuickStatus(user, 'suspended')}>
                          Suspend
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" className="h-9 rounded-full px-3 text-xs text-emerald-600 border-emerald-200" onClick={() => handleQuickStatus(user, 'active')}>
                          Activate
                        </Button>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground italic pt-1 border-t border-border">Your account</p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="hidden md:block bg-card rounded-2xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 border-b border-border">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium text-muted-foreground">Name</th>
                    <th className="px-4 py-3 text-left font-medium text-muted-foreground">Login ID</th>
                    <th className="px-4 py-3 text-left font-medium text-muted-foreground">Role</th>
                    <th className="px-4 py-3 text-left font-medium text-muted-foreground">Staff Role</th>
                    <th className="px-4 py-3 text-left font-medium text-muted-foreground">Status</th>
                    <th className="px-4 py-3 text-right font-medium text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((user) => {
                    const sc = ACCOUNT_STATUS_COLORS[user.account_status] || ACCOUNT_STATUS_COLORS.active;
                    const isSelf = user.id === currentUser?.id;
                    return (
                      <tr key={user.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3 font-medium text-foreground">{user.full_name}</td>
                        <td className="px-4 py-3 text-muted-foreground font-mono text-xs">{user.login_id}</td>
                        <td className="px-4 py-3">
                          <span className="text-xs px-2 py-1 rounded-xl bg-muted font-medium">
                            {ROLE_LABELS[user.role] || user.role}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {user.role === 'staff' || user.role === 'admin'
                            ? (STAFF_ROLE_LABELS[user.staff_role] || (user.role === 'admin' ? '\u2014' : 'Teacher'))
                            : '\u2014'}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`text-xs px-2 py-1 rounded-xl font-medium ${sc.bg} ${sc.text}`}>
                            {ACCOUNT_STATUS_LABELS[user.account_status] || user.account_status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            {isSelf ? (
                              <span className="text-xs text-muted-foreground italic">You</span>
                            ) : (
                              <>
                                {user.role !== 'admin' && (
                                  <Button size="sm" variant="ghost" onClick={() => openEdit(user)} className="h-8 px-2">
                                    <Shield className="w-3.5 h-3.5" />
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => handleResetPassword(user)}
                                  disabled={resetting === user.id}
                                  className="h-8 px-2"
                                  title="Reset password"
                                >
                                  {resetting === user.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                                </Button>
                                {user.account_status === 'active' ? (
                                  <Button size="sm" variant="ghost" onClick={() => handleQuickStatus(user, 'suspended')} className="h-8 px-2 text-amber-600" title="Suspend">
                                    Suspend
                                  </Button>
                                ) : (
                                  <Button size="sm" variant="ghost" onClick={() => handleQuickStatus(user, 'active')} className="h-8 px-2 text-emerald-600" title="Activate">
                                    Activate
                                  </Button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <Paginator total={totalUsers} page={page} perPage={PER_PAGE} onPage={setPage} />
        </>
      )}

      {/* Mobile Filter Drawer */}
      <Drawer open={filterDrawerOpen} onOpenChange={setFilterDrawerOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Filter Users</DrawerTitle>
          </DrawerHeader>
          <div className="px-4 space-y-4 pb-2">
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={filterRole} onValueChange={setFilterRole}>
                <SelectTrigger className="min-h-[44px]"><SelectValue placeholder="All roles" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Roles</SelectItem>
                  <SelectItem value="admin">Admins</SelectItem>
                  <SelectItem value="staff">Staff</SelectItem>
                  <SelectItem value="student">Students</SelectItem>
                  <SelectItem value="parent">Parents</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="min-h-[44px]"><SelectValue placeholder="All statuses" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="suspended">Suspended</SelectItem>
                  <SelectItem value="disabled">Disabled</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DrawerFooter className="flex-row gap-2.5">
            <Button variant="outline" className="flex-1 rounded-full min-h-[44px]" onClick={() => { setFilterRole('all'); setFilterStatus('all'); }}>
              Reset
            </Button>
            <Button className="flex-1 rounded-full min-h-[44px]" onClick={() => setFilterDrawerOpen(false)}>
              Apply
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {/* Edit dialog */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {editing?.full_name}</DialogTitle>
          </DialogHeader>
          {editing && (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Role</Label>
                <div className="text-sm text-muted-foreground px-3 py-2 bg-muted rounded-xl">
                  {ROLE_LABELS[editing.role]} (cannot be changed)
                </div>
              </div>

              {(editing.role === 'staff' || editing.role === 'admin') && (
                <div className="space-y-2">
                  <Label>Staff Sub-Role</Label>
                  <Select
                    value={editForm.staff_role || (editing.role === 'admin' ? 'full_admin' : '')}
                    onValueChange={(v) => setEditForm((f) => ({ ...f, staff_role: v === 'full_admin' ? '' : v }))}
                  >
                    <SelectTrigger className="w-full"><SelectValue placeholder="Select sub-role" /></SelectTrigger>
                    <SelectContent>
                      {editing.role === 'admin' ? (
                        <SelectItem value="full_admin">Full Administrator</SelectItem>
                      ) : (
                        <SelectItem value="teacher">Teacher</SelectItem>
                      )}
                      {STAFF_ROLE_ORDER
                        .filter((r) => r !== 'teacher' || editing.role === 'staff')
                        .filter((r) => editing.role === 'admin' ? r === 'vice_admin' : r !== 'vice_admin')
                        .map((r) => (
                          <SelectItem key={r} value={r}>{STAFF_ROLE_LABELS[r]}</SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {editing.role === 'admin'
                      ? 'Vice Admin gets admin portal access but cannot change school settings.'
                      : 'Controls which menu items this staff member sees in the staff portal.'}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <Label>Account Status</Label>
                <Select
                  value={editForm.account_status}
                  onValueChange={(v) => setEditForm((f) => ({ ...f, account_status: v }))}
                >
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                    <SelectItem value="suspended">Suspended</SelectItem>
                    <SelectItem value="disabled">Disabled</SelectItem>
                  </SelectContent>
                </Select>
                {isAccountBlocked(editForm.account_status) && (
                  <p className="text-xs text-amber-600">This will prevent the user from logging in.</p>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatPill({ label, value, tone = 'default' }) {
  const tones = {
    default: 'bg-muted/50 text-foreground',
    emerald: 'bg-emerald-500/10 text-emerald-600',
    amber: 'bg-amber-500/10 text-amber-600',
    red: 'bg-destructive/10 text-destructive',
  };
  return (
    <div className={`rounded-xl p-2.5 text-center ${tones[tone] || tones.default}`}>
      <p className="text-lg font-bold">{value}</p>
      <p className="text-xs opacity-80">{label}</p>
    </div>
  );
}