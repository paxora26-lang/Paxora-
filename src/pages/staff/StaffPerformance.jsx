import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { filterAll } from '@/lib/entityPagination';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Wallet, ArrowRight, AlertCircle, Loader2, Clock, CheckCircle2, XCircle, Award } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { format, isValid } from 'date-fns';
import { toast } from 'sonner';
import { calculateBonusAmount, getCurrentMonthKey } from '@/lib/performanceRewards';
import PointsHero from '@/components/staff/PointsHero';
import PageHeader from '@/components/shared/PageHeader';
import { AppListCard } from '@/components/mobile';

const PROGRESS_TARGET = 1000;

function formatSafeDate(val, fallback = '') {
  if (!val) return fallback;
  const d = new Date(val);
  return isValid(d) ? format(d, 'dd MMM yyyy') : fallback;
}

function formatMonth(monthKey) {
  if (!monthKey) return '';
  const [y, m] = monthKey.split('-');
  return new Date(Number(y), Number(m) - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function StatusBadge({ status }) {
  const map = {
    pending: { label: 'Pending', cls: 'text-amber-700 dark:text-amber-400', icon: Clock },
    approved: { label: 'Approved', cls: 'text-blue-700 dark:text-blue-400', icon: CheckCircle2 },
    rejected: { label: 'Rejected', cls: 'text-red-600 dark:text-red-400', icon: XCircle },
    paid: { label: 'Paid', cls: 'text-emerald-700 dark:text-emerald-400', icon: CheckCircle2 },
  };
  const s = map[status] || map.pending;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${s.cls}`}>
      <s.icon className="w-3.5 h-3.5" />
      {s.label}
    </span>
  );
}

export default function StaffPerformance() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const currentMonth = getCurrentMonthKey();
  const [requesting, setRequesting] = useState(false);

  const { data: myLogs = [] } = useQuery({ queryKey: ['myPointLogs', currentUser?.id], queryFn: () => filterAll(base44.entities.PointLog, { staff_user_id: currentUser.id }), enabled: !!currentUser?.id });
  const { data: myActivities = [] } = useQuery({ queryKey: ['myActivities', currentUser?.id], queryFn: () => filterAll(base44.entities.PerformanceActivity, { staff_user_id: currentUser.id }), enabled: !!currentUser?.id });
  const { data: allMonthLogs = [] } = useQuery({ queryKey: ['allMonthLogs', currentMonth], queryFn: () => filterAll(base44.entities.PointLog, { month_key: currentMonth }) });
  const { data: bankDetails = [] } = useQuery({ queryKey: ['myBankDetails', currentUser?.id], queryFn: () => filterAll(base44.entities.TeacherBankDetail, { staff_user_id: currentUser.id }), enabled: !!currentUser?.id });
  const { data: bonusRequests = [] } = useQuery({ queryKey: ['myBonusRequests', currentUser?.id], queryFn: () => filterAll(base44.entities.BonusRequest, { staff_user_id: currentUser.id }), enabled: !!currentUser?.id });
  const { data: myPayments = [] } = useQuery({ queryKey: ['myPayments', currentUser?.id], queryFn: () => filterAll(base44.entities.PaymentHistory, { staff_user_id: currentUser.id }), enabled: !!currentUser?.id });
  const { data: config = [] } = useQuery({ queryKey: ['rewardConfig'], queryFn: () => base44.entities.RewardConfig.list() });

  /** @type {Record<string, any>} */
  const cfg = config[0] || {};
  const bank = bankDetails[0];
  const monthPoints = myLogs.filter(l => l.month_key === currentMonth).reduce((s, l) => s + (l.points || 0), 0);
  const lifetimePoints = myLogs.reduce((s, l) => s + (l.points || 0), 0);
  const bonusAmount = calculateBonusAmount(monthPoints, cfg.bonus_levels || []);
  const progressPct = Math.min(100, Math.round((monthPoints / PROGRESS_TARGET) * 100));

  const teacherTotals = {};
  allMonthLogs.forEach(l => { teacherTotals[l.staff_user_id] = (teacherTotals[l.staff_user_id] || 0) + l.points; });
  const ranked = Object.entries(teacherTotals).sort((a, b) => b[1] - a[1]);
  const myRank = myLogs.filter(l => l.month_key === currentMonth).length > 0 ? ranked.findIndex(([id]) => id === currentUser?.id) + 1 : 0;

  const currentRequest = bonusRequests.find(r => r.month_key === currentMonth);
  const hasActiveRequest = currentRequest && (currentRequest.status === 'pending' || currentRequest.status === 'approved');
  const canRequestBonus = cfg.enabled && bonusAmount > 0 && !currentRequest && !!bank;
  const canEditBank = !hasActiveRequest;

  const recent = [...myActivities].sort((a, b) => (new Date(b.created_date || 0).getTime() || 0) - (new Date(a.created_date || 0).getTime() || 0)).slice(0, 6);

  const handleRequestBonus = async () => {
    if (!currentUser?.id) return;
    if (!bank) { toast.error('Please add your bank details first'); return; }
    setRequesting(true);
    try {
      await base44.entities.BonusRequest.create({
        staff_user_id: currentUser.id,
        staff_name: currentUser.full_name,
        month_key: currentMonth,
        bonus_amount: bonusAmount,
        total_points: monthPoints,
        bank_name: bank.bank_name,
        account_number: bank.account_number,
        account_name: bank.account_name,
        status: 'pending',
        request_date: new Date().toISOString(),
      });
      queryClient.invalidateQueries({ queryKey: ['myBonusRequests'] });
      toast.success('Bonus request submitted successfully');
    } catch {
      toast.error('Failed to submit request');
    } finally {
      setRequesting(false);
    }
  };

  if (!cfg.enabled && cfg.id) {
    return (
      <div className="space-y-6">
        <PageHeader title="Performance Rewards" subtitle="Track your performance and earn monthly bonuses" />
        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-2xl p-6 text-center">
          <AlertCircle className="w-10 h-10 text-amber-500 mx-auto mb-2" />
          <p className="font-semibold text-foreground">Rewards Currently Disabled</p>
          <p className="text-sm text-muted-foreground mt-1">The performance rewards system is temporarily disabled by the administrator.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Performance Rewards" subtitle="Track your performance and earn monthly bonuses" />

      <PointsHero
        monthPoints={monthPoints}
        lifetimePoints={lifetimePoints}
        myRank={myRank}
        bonusAmount={bonusAmount}
        progressPct={progressPct}
        maxBonus={cfg.max_monthly_bonus || 500}
        target={PROGRESS_TARGET}
        monthLabel={formatMonth(currentMonth)}
      />

      {/* Bonus Request Status */}
      <div className="bg-card rounded-2xl border border-border p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-foreground text-sm flex items-center gap-2"><Wallet className="w-4 h-4 text-primary" />Monthly Bonus Status</h3>
          {currentRequest && <StatusBadge status={currentRequest.status} />}
        </div>
        {!currentRequest ? (
          <div>
            <p className="text-sm text-muted-foreground mb-3">
              {bonusAmount > 0
                ? `You are eligible for ₦${bonusAmount.toLocaleString()} bonus for ${formatMonth(currentMonth)}.`
                : `Earn at least 300 points this month to qualify for a bonus.`}
            </p>
            <Button onClick={handleRequestBonus} disabled={!canRequestBonus || requesting} className="w-full sm:w-auto rounded-full min-h-[44px]">
              {requesting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Wallet className="w-4 h-4 mr-2" />}
              Request Monthly Bonus
            </Button>
            {!bank && <p className="text-xs text-amber-600 mt-2">Add your bank details below to request a bonus.</p>}
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Month</span><span className="font-medium">{formatMonth(currentRequest.month_key)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Points</span><span className="font-medium tabular-nums">{currentRequest.total_points}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Bonus Amount</span><span className="font-bold text-foreground tabular-nums">₦{currentRequest.bonus_amount?.toLocaleString()}</span></div>
            {currentRequest.status === 'paid' && currentRequest.paid_date && (
              <div className="flex justify-between"><span className="text-muted-foreground">Paid Date</span><span className="font-medium">{formatSafeDate(currentRequest.paid_date, '—')}</span></div>
            )}
            {currentRequest.status === 'paid' && currentRequest.reference_number && (
              <div className="flex justify-between"><span className="text-muted-foreground">Reference</span><span className="font-medium text-emerald-600 font-mono text-xs">{currentRequest.reference_number}</span></div>
            )}
            {currentRequest.status === 'pending' && <p className="text-xs text-amber-600 pt-1">Your request is awaiting admin approval.</p>}
          </div>
        )}
      </div>

      {/* Bank Details Status */}
      <AppListCard
        to="/staff/bank-details"
        icon={bank ? CheckCircle2 : AlertCircle}
        iconBgClass={bank ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'}
        title={bank ? 'Bank Details Verified' : 'Bank Details Not Added'}
        subtitle={bank ? `${bank.bank_name} · ${bank.account_number}` : 'Add your bank details to request bonus payments'}
        statusText={bank ? 'Manage' : 'Add'}
        statusTone={bank ? 'success' : 'warning'}
        showChevron
      />
      {!canEditBank && (
        <p className="text-xs text-amber-600 dark:text-amber-400 px-1 -mt-3">
          Bank details cannot be edited while a payment request is pending.
        </p>
      )}

      {/* Payment History Summary */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="font-semibold text-foreground text-sm">Payment History</h3>
          <Link to="/staff/payments" className="text-xs font-medium text-primary inline-flex items-center gap-1 hover:underline">
            View All <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        {myPayments.length === 0 ? (
          <div className="bg-card rounded-2xl border border-border p-5 text-center text-sm text-muted-foreground">
            No payments yet. Your bonus payments will appear here once processed.
          </div>
        ) : (
          <div className="space-y-2">
            {[...myPayments].sort((a, b) => (new Date(b.payment_date || 0).getTime() || 0) - (new Date(a.payment_date || 0).getTime() || 0)).slice(0, 3).map(p => (
              <AppListCard
                key={p.id}
                to="/staff/payments"
                icon={Wallet}
                iconBgClass="bg-emerald-500/10 text-emerald-600"
                title={formatMonth(p.month_key)}
                subtitle={formatSafeDate(p.payment_date)}
                meta={p.reference_number || undefined}
                rightValue={`₦${(p.bonus_amount || 0).toLocaleString()}`}
                statusText="Paid"
                statusTone="success"
              />
            ))}
          </div>
        )}
      </div>

      {/* Recent Activities */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="font-semibold text-foreground text-sm">Recent Activities</h3>
          <Link to="/staff/performance-history" className="text-xs font-medium text-primary inline-flex items-center gap-1 hover:underline">
            View All <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        {recent.length === 0 ? (
          <div className="bg-card rounded-2xl border border-border p-5 text-center text-sm text-muted-foreground">
            No activities yet. Complete tasks to earn points!
          </div>
        ) : (
          <div className="space-y-2">
            {recent.map((a) => (
              <AppListCard
                key={a.id}
                icon={Award}
                iconBgClass="bg-amber-500/10 text-amber-600"
                title={a.task_name}
                subtitle={formatSafeDate(a.created_date, '—')}
                rightValue={`+${a.points} pts`}
                statusTone="success"
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}