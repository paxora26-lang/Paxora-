import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { filterAll } from '@/lib/entityPagination';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { ArrowLeft, Trophy, TrendingUp, Award } from 'lucide-react';
import { Link } from 'react-router-dom';
import { format, isValid } from 'date-fns';
import { TASK_ICONS, getCurrentMonthKey } from '@/lib/performanceRewards';
import PageHeader from '@/components/shared/PageHeader';
import { AppSegmentedTabs, AppListCard } from '@/components/mobile';

function formatSafeDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  return isValid(d) ? format(d, 'dd MMM yyyy') : '—';
}

export default function StaffPerformanceHistory() {
  const { currentUser } = useSchoolAuth();
  const currentMonth = getCurrentMonthKey();
  const [filter, setFilter] = useState('all');

  const { data: myLogs = [], isLoading } = useQuery({
    queryKey: ['myPointLogs', currentUser?.id],
    queryFn: () => filterAll(base44.entities.PointLog, { staff_user_id: currentUser.id }),
    enabled: !!currentUser?.id,
  });

  // Sort ascending to compute running total, then reverse for display
  const sorted = useMemo(() => {
    return [...myLogs].sort((a, b) => (new Date(a.created_date || 0).getTime() || 0) - (new Date(b.created_date || 0).getTime() || 0));
  }, [myLogs]);

  let running = 0;
  const withTotals = sorted.map(l => {
    running += l.points || 0;
    return { ...l, running_total: running };
  }).reverse();

  const filtered = filter === 'month'
    ? withTotals.filter(l => l.month_key === currentMonth)
    : withTotals;

  const monthPoints = myLogs.filter(l => l.month_key === currentMonth).reduce((s, l) => s + (l.points || 0), 0);
  const lifetimePoints = myLogs.reduce((s, l) => s + (l.points || 0), 0);

  return (
    <div className="space-y-5">
      <div>
        <Link to="/staff/performance" className="hidden md:inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-2">
          <ArrowLeft className="w-4 h-4" /> Back to Dashboard
        </Link>
        <PageHeader title="Performance History" subtitle="Complete record of your performance activities" />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="bg-card rounded-2xl border border-border p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-500/20 flex items-center justify-center shrink-0"><Trophy className="w-4 h-4 text-amber-500" /></div>
          <div className="min-w-0"><p className="text-xs text-muted-foreground">This Month</p><p className="text-lg font-bold tabular-nums">{monthPoints.toLocaleString()} pts</p></div>
        </div>
        <div className="bg-card rounded-2xl border border-border p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-500/20 flex items-center justify-center shrink-0"><TrendingUp className="w-4 h-4 text-blue-500" /></div>
          <div className="min-w-0"><p className="text-xs text-muted-foreground">Lifetime</p><p className="text-lg font-bold tabular-nums">{lifetimePoints.toLocaleString()} pts</p></div>
        </div>
      </div>

      <AppSegmentedTabs
        value={filter}
        onChange={setFilter}
        items={[
          { value: 'all', label: 'All Time', count: withTotals.length },
          { value: 'month', label: 'This Month', count: withTotals.filter(l => l.month_key === currentMonth).length },
        ]}
      />

      {isLoading ? (
        <div className="text-center py-8 text-muted-foreground">Loading...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-card rounded-2xl border border-border p-8 text-center">
          <p className="text-muted-foreground">No performance activities yet.</p>
          <p className="text-sm text-muted-foreground mt-1">Complete tasks like attendance, lesson notes, and result uploads to earn points.</p>
        </div>
      ) : (
        <>
          <div className="md:hidden space-y-2.5">
            {filtered.map((l) => (
              <AppListCard
                key={l.id}
                icon={Award}
                iconBgClass={l.points > 0 ? 'bg-emerald-500/10 text-emerald-600' : 'bg-red-500/10 text-red-600'}
                title={l.reason || l.task_type}
                subtitle={formatSafeDate(l.created_date)}
                meta={l.performed_by_name && l.action_type !== 'award' ? `by ${l.performed_by_name}` : undefined}
                rightValue={`${l.points > 0 ? '+' : ''}${l.points} pts`}
                rightMeta={`Total: ${l.running_total}`}
                statusText="Completed"
                statusTone={l.points >= 0 ? 'success' : 'error'}
              />
            ))}
          </div>

          <div className="hidden md:block bg-card rounded-2xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50">
                  <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider">
                    <th className="px-4 py-3 font-medium">Task / Activity</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium text-right">Points</th>
                    <th className="px-4 py-3 font-medium text-right">Running Total</th>
                    <th className="px-4 py-3 font-medium text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((l) => (
                    <tr key={l.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="text-lg">{TASK_ICONS[l.task_type] || '⭐'}</span>
                          <div>
                            <p className="font-medium">{l.reason || l.task_type}</p>
                            {l.performed_by_name && l.action_type !== 'award' && (
                              <p className="text-xs text-muted-foreground">by {l.performed_by_name}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatSafeDate(l.created_date)}</td>
                      <td className="px-4 py-3 text-right">
                        <span className={`font-bold tabular-nums ${l.points > 0 ? 'text-emerald-600' : 'text-red-500'}`}>{l.points > 0 ? '+' : ''}{l.points}</span>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-foreground tabular-nums">{l.running_total}</td>
                      <td className="px-4 py-3 text-center">
                        <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          Completed
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}