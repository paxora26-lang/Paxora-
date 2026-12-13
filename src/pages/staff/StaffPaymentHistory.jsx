import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { filterAll } from '@/lib/entityPagination';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { ArrowLeft, Wallet, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { format, isValid } from 'date-fns';
import PageHeader from '@/components/shared/PageHeader';
import { AppSummaryCard, AppListCard } from '@/components/mobile';

function formatMonth(monthKey) {
  if (!monthKey) return '';
  const [y, m] = monthKey.split('-');
  return new Date(Number(y), Number(m) - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function formatSafeDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  return isValid(d) ? format(d, 'dd MMM yyyy') : '—';
}

export default function StaffPaymentHistory() {
  const { currentUser } = useSchoolAuth();

  const { data: payments = [], isLoading } = useQuery({
    queryKey: ['myPayments', currentUser?.id],
    queryFn: () => filterAll(base44.entities.PaymentHistory, { staff_user_id: currentUser.id }),
    enabled: !!currentUser?.id,
  });

  const sorted = [...payments].sort((a, b) => (new Date(b.payment_date || 0).getTime() || 0) - (new Date(a.payment_date || 0).getTime() || 0));
  const totalPaid = sorted.reduce((s, p) => s + (p.bonus_amount || 0), 0);

  return (
    <div className="space-y-5">
      <div>
        <Link to="/staff/performance" className="hidden md:inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-2">
          <ArrowLeft className="w-4 h-4" /> Back to Dashboard
        </Link>
        <PageHeader title="Payment History" subtitle="Your bonus payment records" />
      </div>

      {sorted.length > 0 && (
        <AppSummaryCard
          label="Total Bonus Received"
          value={`₦${totalPaid.toLocaleString()}`}
          subtitle={`${sorted.length} processed payout${sorted.length === 1 ? '' : 's'}`}
        />
      )}

      {isLoading ? (
        <div className="text-center py-8 text-muted-foreground">Loading...</div>
      ) : sorted.length === 0 ? (
        <div className="bg-card rounded-2xl border border-border p-8 text-center">
          <CheckCircle2 className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
          <p className="font-medium text-foreground">No Payments Yet</p>
          <p className="text-sm text-muted-foreground mt-1">Your bonus payments will appear here once processed by the administrator.</p>
        </div>
      ) : (
        <>
          <div className="md:hidden space-y-2.5">
            {sorted.map((p) => (
              <AppListCard
                key={p.id}
                icon={Wallet}
                iconBgClass="bg-emerald-500/10 text-emerald-600"
                title={formatMonth(p.month_key)}
                subtitle={formatSafeDate(p.payment_date)}
                meta={[p.reference_number, p.paid_by_name ? `by ${p.paid_by_name}` : ''].filter(Boolean).join(' · ') || undefined}
                rightValue={`₦${(p.bonus_amount || 0).toLocaleString()}`}
                rightMeta={`${p.points || 0} pts`}
                statusText="Paid"
                statusTone="success"
              />
            ))}
          </div>

          <div className="hidden md:block bg-card rounded-2xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50">
                  <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider">
                    <th className="px-4 py-3 font-medium">Month</th>
                    <th className="px-4 py-3 font-medium text-right">Points</th>
                    <th className="px-4 py-3 font-medium text-right">Bonus</th>
                    <th className="px-4 py-3 font-medium">Payment Date</th>
                    <th className="px-4 py-3 font-medium">Reference</th>
                    <th className="px-4 py-3 font-medium">Paid By</th>
                    <th className="px-4 py-3 font-medium">Admin Note</th>
                    <th className="px-4 py-3 font-medium text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sorted.map((p) => (
                    <tr key={p.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3 font-medium">{formatMonth(p.month_key)}</td>
                      <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{p.points || 0}</td>
                      <td className="px-4 py-3 text-right font-bold text-foreground tabular-nums">₦{(p.bonus_amount || 0).toLocaleString()}</td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatSafeDate(p.payment_date)}</td>
                      <td className="px-4 py-3"><span className="font-mono text-xs text-primary">{p.reference_number || '—'}</span></td>
                      <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{p.paid_by_name || '—'}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground max-w-[150px] truncate" title={p.admin_note}>{p.admin_note || '—'}</td>
                      <td className="px-4 py-3 text-center">
                        <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          Paid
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