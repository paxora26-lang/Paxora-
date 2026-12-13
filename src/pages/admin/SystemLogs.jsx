import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { supabaseCount } from '@/lib/supabaseClientRead';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Info, XCircle, Trash2, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import PageHeader from '@/components/shared/PageHeader';
import Paginator from '@/components/ui/Pagination';
import { AppSearchFilterBar, AppSegmentedTabs } from '@/components/mobile';

const LEVEL_CONFIG = {
  error:   { label: 'Error',   icon: XCircle,      textCls: 'text-destructive' },
  warning: { label: 'Warning', icon: AlertTriangle, textCls: 'text-amber-600' },
  info:    { label: 'Info',    icon: Info,          textCls: 'text-primary' },
};

const PER_PAGE = 25;

export default function SystemLogs() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const schoolId = currentUser?.school_id;
  const [search, setSearch] = useState('');
  const [filterLevel, setFilterLevel] = useState('all');
  const [page, setPage] = useState(1);
  const [clearing, setClearing] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const debouncedSearch = useDebouncedValue(search, 300);
  useEffect(() => { setPage(1); }, [debouncedSearch, filterLevel]);

  const { data: logPage, isLoading, refetch } = useQuery({
    queryKey: ['system-logs', schoolId || 'none', page, debouncedSearch, filterLevel],
    queryFn: () => base44.entities.SystemLog.listPaginated({
      filter: filterLevel !== 'all' ? { level: filterLevel } : {},
      sort: '-created_date',
      page,
      perPage: PER_PAGE,
      search: debouncedSearch,
      searchFields: ['source', 'message'],
    }),
    enabled: !!schoolId,
    staleTime: 10000,
    placeholderData: keepPreviousData,
  });

  const { data: counts = { total: 0, error: 0, warning: 0, info: 0 } } = useQuery({
    queryKey: ['system-logs-counts', schoolId || 'none'],
    queryFn: async () => {
      const [total, error, warning, info] = await Promise.all([
        supabaseCount('SystemLog', { schoolId }),
        supabaseCount('SystemLog', { schoolId, filter: { level: 'error' } }),
        supabaseCount('SystemLog', { schoolId, filter: { level: 'warning' } }),
        supabaseCount('SystemLog', { schoolId, filter: { level: 'info' } }),
      ]);
      return { total, error, warning, info };
    },
    enabled: !!schoolId,
    staleTime: 15000,
  });

  const filtered = logPage?.records || [];
  const totalFiltered = logPage?.total ?? 0;
  const errorCount = counts.error;
  const warnCount = counts.warning;

  const handleClearOld = async () => {
    setClearing(true);
    try {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - 7);
      const infoLogs = await base44.entities.SystemLog.filter({ level: 'info' }, '-created_date', 500);
      const old = infoLogs.filter(l => {
        if (!l.created_date) return false;
        const d = new Date(l.created_date);
        return !isNaN(d.getTime()) && d < cutoff;
      });
      await Promise.all(old.map(l => base44.entities.SystemLog.delete(l.id)));
      queryClient.invalidateQueries({ queryKey: ['system-logs'] });
      queryClient.invalidateQueries({ queryKey: ['system-logs-counts'] });
      toast.success(`Cleared ${old.length} old INFO log(s)`);
      setConfirmClearOpen(false);
    } catch (err) {
      toast.error(err?.message || 'Failed to clear logs');
    } finally {
      setClearing(false);
    }
  };

  const handleDeleteOne = async (id) => {
    try {
      await base44.entities.SystemLog.delete(id);
      queryClient.invalidateQueries({ queryKey: ['system-logs'] });
    } catch (err) {
      toast.error(err?.message || 'Failed to delete log');
    }
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <PageHeader title="System Logs" subtitle="Monitor errors, warnings, and system events"
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="rounded-full min-h-[38px]" onClick={() => refetch()}>
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh
            </Button>
            <Button variant="outline" size="sm" className="rounded-full min-h-[38px]" onClick={() => setConfirmClearOpen(true)} disabled={clearing}>
              <Trash2 className="w-3.5 h-3.5 mr-1.5" /> Clear Old
            </Button>
          </div>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        {[
          { label: 'Total Logs', value: counts.total, color: 'text-foreground' },
          { label: 'Errors', value: errorCount, color: 'text-destructive' },
          { label: 'Warnings', value: warnCount, color: 'text-amber-600' },
        ].map(({ label, value, color }) => (
          <Card key={label} className="rounded-2xl">
            <CardContent className="p-3.5 sm:p-4 text-center">
              <p className={`text-xl sm:text-2xl font-bold tabular-nums ${color}`}>{value}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <AppSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search source or message..."
      />

      <AppSegmentedTabs
        value={filterLevel}
        onChange={setFilterLevel}
        items={[
          { value: 'all', label: 'All', count: counts.total },
          { value: 'error', label: 'Errors', count: errorCount },
          { value: 'warning', label: 'Warnings', count: warnCount },
          { value: 'info', label: 'Info', count: counts.info },
        ]}
      />

      <Card className="rounded-2xl overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">Loading logs...</div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center">
              <ShieldCheck className="w-10 h-10 text-emerald-600 mx-auto mb-3" />
              <p className="font-medium text-foreground">No logs found</p>
              <p className="text-sm text-muted-foreground">System is running clean.</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filtered.map(log => {
                const cfg = LEVEL_CONFIG[log.level] || LEVEL_CONFIG.info;
                const LevelIcon = cfg.icon;
                return (
                  <div key={log.id} className="p-4 flex items-start gap-3 hover:bg-muted/20 transition-colors">
                    <LevelIcon className={`w-4 h-4 mt-0.5 shrink-0 ${cfg.textCls}`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-xs text-muted-foreground truncate">
                          <span className={`font-semibold ${cfg.textCls}`}>{cfg.label}</span>
                          {log.source ? ` · ${log.source}` : ''}
                          {log.user_role ? ` · ${log.user_role}` : ''}
                        </p>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {log.created_date ? new Date(log.created_date).toLocaleString() : ''}
                        </span>
                      </div>
                      <p className="text-sm text-foreground mt-1">{log.message}</p>
                      {log.details && (
                        <p className="text-xs text-muted-foreground mt-1 font-mono break-all">{log.details}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label="Delete log"
                      onClick={() => handleDeleteOne(log.id)}
                      className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-muted transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
      <Paginator total={totalFiltered} page={page} perPage={PER_PAGE} onPage={setPage} />

      <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Clear old INFO logs?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete all INFO logs older than 7 days. Error and warning logs will remain untouched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleClearOld} disabled={clearing}>
              {clearing ? 'Clearing...' : 'Clear Old Info'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}