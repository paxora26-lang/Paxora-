import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { CheckCircle, XCircle, LogOut as LogOutIcon, Activity, LogIn } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from '@/components/ui/select';
import { AppSegmentedTabs, AppSearchFilterBar, AppListCard } from '@/components/mobile';

const ROLE_LABELS = {
  admin: 'School Admin',
  staff: 'Staff',
  student: 'Student',
  parent: 'Parent',
  superadmin: 'Super Admin',
  unknown: 'Unknown',
};

const STATUS_STYLES = {
  success: { bg: 'bg-emerald-500/10', text: 'text-emerald-600', icon: CheckCircle },
  failed: { bg: 'bg-red-500/10', text: 'text-red-600', icon: XCircle },
};

const ACTION_LABELS = {
  student_created: 'Student Created',
  student_updated: 'Student Updated',
  student_deleted: 'Student Deleted',
  staff_created: 'Staff Created',
  staff_updated: 'Staff Updated',
  staff_deleted: 'Staff Deleted',
  parent_created: 'Parent Created',
  parent_updated: 'Parent Updated',
  parent_deleted: 'Parent Deleted',
  class_created: 'Class Created',
  class_updated: 'Class Updated',
  class_deleted: 'Class Deleted',
  result_published: 'Result Published',
  attendance_modified: 'Attendance Modified',
  user_created: 'User Created',
  user_updated: 'User Updated',
  user_deleted: 'User Deleted',
  password_reset: 'Password Reset',
  role_changed: 'Role Changed',
  account_activated: 'Account Activated',
  account_suspended: 'Account Suspended',
  account_disabled: 'Account Disabled',
  account_status_changed: 'Account Status Changed',
  settings_changed: 'Settings Changed',
  branch_created: 'Branch Created',
  branch_updated: 'Branch Updated',
  branch_deleted: 'Branch Deleted',
  import_completed: 'Import Completed',
  export_completed: 'Export Completed',
  other: 'Other',
};

export default function AuditLogs() {
  const [activeTab, setActiveTab] = useState('logins');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(0);
  const pageSize = 50;

  // Login logs
  const { data: logs = [], isLoading: logsLoading } = useQuery({
    queryKey: ['superadmin-audit-logs'],
    queryFn: () => superAdmin.entities.LoginLog.list('-login_time', 500),
    staleTime: 30000,
  });

  // System audit logs
  const { data: systemLogs = [], isLoading: sysLoading } = useQuery({
    queryKey: ['superadmin-system-logs'],
    queryFn: () => superAdmin.entities.SystemAuditLog.list('-created_date', 500),
    staleTime: 30000,
  });

  // ── Login logs filtering ────────────────────────────────────────────
  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (statusFilter !== 'all' && log.login_status !== statusFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        const haystack = `${log.user_login_id} ${log.user_role} ${log.failure_reason || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [logs, search, statusFilter]);

  // ── System logs filtering ───────────────────────────────────────────
  const filteredSysLogs = useMemo(() => {
    return systemLogs.filter((log) => {
      if (search) {
        const q = search.toLowerCase();
        const haystack = `${log.action} ${log.description || ''} ${log.user_name || ''} ${log.school_identifier || ''} ${log.entity_name || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [systemLogs, search]);

  const paged = (activeTab === 'logins' ? filteredLogs : filteredSysLogs).slice(page * pageSize, (page + 1) * pageSize);
  const totalPages = Math.ceil((activeTab === 'logins' ? filteredLogs : filteredSysLogs).length / pageSize);

  const successCount = logs.filter((l) => l.login_status === 'success').length;
  const failedCount = logs.filter((l) => l.login_status === 'failed').length;

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <PageHeader title="Audit Logs" subtitle="Platform-wide login & system activity" />

      <AppSegmentedTabs
        value={activeTab}
        onChange={(val) => { setActiveTab(val); setPage(0); }}
        items={[
          { value: 'logins', label: 'Login Logs', count: logs.length },
          { value: 'system', label: 'System Activity', count: systemLogs.length },
        ]}
      />

      {/* Summary cards */}
      {activeTab === 'logins' ? (
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <SummaryCard label="Total Logins" value={logs.length} />
          <SummaryCard label="Successful" value={successCount} tone="emerald" />
          <SummaryCard label="Failed" value={failedCount} tone="red" />
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <SummaryCard label="Total Actions" value={systemLogs.length} />
          <SummaryCard label="Users" value={systemLogs.filter((l) => l.action?.includes('user') || l.action?.includes('account') || l.action?.includes('role') || l.action === 'password_reset').length} />
          <SummaryCard label="Data Changes" value={systemLogs.filter((l) => l.action?.includes('student') || l.action?.includes('staff') || l.action?.includes('parent')).length} />
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1 min-w-0">
          <AppSearchFilterBar
            value={search}
            onChange={(val) => { setSearch(val); setPage(0); }}
            placeholder={activeTab === 'logins' ? 'Search by email, role, or reason...' : 'Search by action, user, or school...'}
          />
        </div>
        {activeTab === 'logins' && (
          <Select
            value={statusFilter}
            onValueChange={(v) => { setStatusFilter(v); setPage(0); }}
          >
            <SelectTrigger className="sm:w-40 rounded-full h-11">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="success">Success</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Records */}
      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        {(activeTab === 'logins' ? logsLoading : sysLoading) ? (
          <div className="text-center py-12">
            <div className="w-6 h-6 border-4 border-muted border-t-primary rounded-full animate-spin mx-auto" />
          </div>
        ) : paged.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-sm text-muted-foreground">No records found.</p>
          </div>
        ) : activeTab === 'logins' ? (
          <>
            <div className="md:hidden p-3 space-y-2.5">
              {paged.map((log) => (
                <AppListCard
                  key={log.id}
                  icon={LogIn}
                  iconBgClass={log.login_status === 'success' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-red-500/10 text-red-600'}
                  title={log.user_login_id}
                  subtitle={ROLE_LABELS[log.user_role] || log.user_role}
                  meta={log.failure_reason || (log.login_time ? new Date(log.login_time).toLocaleString() : '—')}
                  statusText={log.login_status}
                  statusTone={log.login_status === 'success' ? 'success' : 'error'}
                />
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground uppercase">
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Login Time</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Reason / Device</th>
                  <th className="px-4 py-3 font-medium">Logout</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((log) => {
                  const style = STATUS_STYLES[log.login_status] || STATUS_STYLES.failed;
                  const StatusIcon = style.icon;
                  return (
                    <tr key={log.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{log.user_login_id}</p>
                        {log.school_id && <p className="text-xs text-muted-foreground">{log.school_id.slice(-8)}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs font-medium text-muted-foreground">{ROLE_LABELS[log.user_role] || log.user_role}</span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                        {log.login_time ? new Date(log.login_time).toLocaleString() : '\u2014'}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium ${style.bg} ${style.text}`}>
                          <StatusIcon className="w-3 h-3" />
                          {log.login_status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground max-w-xs">
                        {log.failure_reason || <span className="opacity-60">{log.user_agent?.slice(0, 40)}{'\u2026'}</span>}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap text-xs">
                        {log.logout_time ? (
                          <span className="inline-flex items-center gap-1">
                            <LogOutIcon className="w-3 h-3" />
                            {new Date(log.logout_time).toLocaleTimeString()}
                          </span>
                        ) : '\u2014'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <>
            <div className="md:hidden p-3 space-y-2.5">
              {paged.map((log) => (
                <AppListCard
                  key={log.id}
                  icon={Activity}
                  iconBgClass="bg-primary/10 text-primary"
                  title={ACTION_LABELS[log.action] || log.action}
                  subtitle={log.user_name || log.school_identifier || 'System'}
                  meta={log.description || (log.created_date ? new Date(log.created_date).toLocaleString() : '—')}
                  rightMeta={log.created_date ? new Date(log.created_date).toLocaleDateString() : ''}
                />
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground uppercase">
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">School</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((log) => (
                  <tr key={log.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                    <td className="px-4 py-3">
                      <span className="text-xs font-medium px-2 py-1 rounded-full bg-primary/10 text-primary">
                        {ACTION_LABELS[log.action] || log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground max-w-xs">
                      {log.description || '\u2014'}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground text-sm">{log.user_name || '\u2014'}</p>
                      <p className="text-xs text-muted-foreground">{ROLE_LABELS[log.user_role] || log.user_role || ''}</p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground text-xs">
                      {log.school_identifier || log.school_id?.slice(-8) || '\u2014'}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap text-xs">
                      {log.created_date ? new Date(log.created_date).toLocaleString() : '\u2014'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border">
            <p className="text-xs text-muted-foreground">
              Page {page + 1} of {totalPages} · {(activeTab === 'logins' ? filteredLogs : filteredSysLogs).length} records
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0}
                className="px-3 py-1.5 rounded-lg text-sm border border-border disabled:opacity-50 hover:bg-muted transition-colors"
              >
                Prev
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={page >= totalPages - 1}
                className="px-3 py-1.5 rounded-lg text-sm border border-border disabled:opacity-50 hover:bg-muted transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SummaryCard({ label, value, tone = 'default' }) {
  const tones = {
    default: 'text-foreground',
    emerald: 'text-emerald-600',
    red: 'text-red-600',
  };
  return (
    <div className="bg-card rounded-xl border border-border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-bold mt-1 ${tones[tone] || tones.default}`}>{value}</p>
    </div>
  );
}