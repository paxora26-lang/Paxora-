import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Download, Wallet, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { format, isValid } from 'date-fns';
import PageHeader from '@/components/shared/PageHeader';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { downloadCsv } from '@/lib/csvExport';
import { AppSummaryCard, AppSearchFilterBar, AppListCard } from '@/components/mobile';

function formatSafeDate(val, fmt = 'dd MMM yyyy', fallback = '—') {
  if (!val) return fallback;
  const d = new Date(val);
  return isValid(d) ? format(d, fmt) : fallback;
}

function formatMonth(monthKey) {
  if (!monthKey) return '';
  const [y, m] = monthKey.split('-');
  return new Date(y, m - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export default function AdminPaymentHistory() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');

  const { data: payments = [], isLoading } = useQuery({
    queryKey: ['allPayments'],
    queryFn: () => base44.entities.PaymentHistory.list(),
  });

  const filtered = useMemo(() => {
    let list = [...payments];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(p =>
        p.staff_name?.toLowerCase().includes(q) ||
        p.staff_id?.toLowerCase().includes(q) ||
        p.department?.toLowerCase().includes(q) ||
        p.reference_number?.toLowerCase().includes(q) ||
        p.paid_by_name?.toLowerCase().includes(q)
      );
    }
    if (statusFilter) list = list.filter(p => p.status === statusFilter);
    if (monthFilter) list = list.filter(p => p.month_key === monthFilter);
    return list.sort((a, b) => (new Date(b.payment_date || 0).getTime() || 0) - (new Date(a.payment_date || 0).getTime() || 0));
  }, [payments, search, statusFilter, monthFilter]);

  const totalPaid = filtered.reduce((s, p) => s + (p.bonus_amount || 0), 0);
  const months = [...new Set(payments.map(p => p.month_key).filter(Boolean))].sort().reverse();

  const exportCSV = () => {
    const headers = ['Teacher', 'Staff ID', 'Department', 'Month', 'Points', 'Bonus', 'Payment Date', 'Reference', 'Paid By', 'Status', 'Note'];
    const rows = filtered.map(p => ({
      Teacher: p.staff_name || '',
      'Staff ID': p.staff_id || '',
      Department: p.department || '',
      Month: formatMonth(p.month_key),
      Points: p.points || 0,
      Bonus: p.bonus_amount || 0,
      'Payment Date': formatSafeDate(p.payment_date, 'yyyy-MM-dd', ''),
      Reference: p.reference_number || '',
      'Paid By': p.paid_by_name || '',
      Status: p.status || '',
      Note: p.admin_note || '',
    }));
    downloadCsv(`payment-history-${new Date().toISOString().split('T')[0]}.csv`, headers, rows);
    toast.success('Payment history exported');
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Payment History" subtitle="Complete record of all bonus payments made"
        actions={
          <>
            <Link to="/admin/bonus-management" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-2">
              <ArrowLeft className="w-4 h-4" /> Back to Bonus Management
            </Link>
            <Button variant="outline" size="sm" onClick={exportCSV}><Download className="w-4 h-4 mr-1" />Export CSV</Button>
          </>
        }
      />

      {/* Summary */}
      <div className="md:hidden">
        <AppSummaryCard
          label="Total Amount Paid"
          value={`₦${totalPaid.toLocaleString()}`}
          subtitle={`${filtered.length} matching records`}
          metrics={[
            { label: 'Filtered', value: filtered.length },
            { label: 'All Records', value: payments.length },
          ]}
        />
      </div>
      <div className="hidden md:grid grid-cols-3 gap-3">
        <div className="bg-card rounded-2xl border border-border p-4">
          <p className="text-xs text-muted-foreground">Total Payments</p>
          <p className="text-xl font-bold tabular-nums">{filtered.length}</p>
        </div>
        <div className="bg-card rounded-2xl border border-border p-4">
          <p className="text-xs text-muted-foreground">Total Amount Paid</p>
          <p className="text-xl font-bold text-emerald-600 tabular-nums">₦{totalPaid.toLocaleString()}</p>
        </div>
        <div className="bg-card rounded-2xl border border-border p-4">
          <p className="text-xs text-muted-foreground">All Records</p>
          <p className="text-xl font-bold tabular-nums">{payments.length}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <AppSearchFilterBar
            value={search}
            onChange={setSearch}
            placeholder="Search teacher, staff ID, reference..."
          />
        </div>
        <Select value={statusFilter || 'all'} onValueChange={(v) => setStatusFilter(v === 'all' ? '' : v)}>
          <SelectTrigger className="w-full sm:w-40 h-11 rounded-full"><SelectValue placeholder="All Statuses" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="paid">Paid</SelectItem>
          </SelectContent>
        </Select>
        <Select value={monthFilter || 'all'} onValueChange={(v) => setMonthFilter(v === 'all' ? '' : v)}>
          <SelectTrigger className="w-full sm:w-44 h-11 rounded-full"><SelectValue placeholder="All Months" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Months</SelectItem>
            {months.map(m => <SelectItem key={m} value={m}>{formatMonth(m)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* Mobile list */}
      <div className="md:hidden space-y-2">
        {isLoading ? (
          <div className="p-8 text-center text-muted-foreground bg-card rounded-2xl border border-border">Loading...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-muted-foreground bg-card rounded-2xl border border-border">
            <Wallet className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
            No payment records found.
          </div>
        ) : filtered.map(p => (
          <AppListCard
            key={p.id}
            title={p.staff_name || 'Staff Member'}
            subtitle={[formatMonth(p.month_key), formatSafeDate(p.payment_date), p.reference_number].filter(Boolean).join(' · ')}
            rightValue={`₦${(p.bonus_amount || 0).toLocaleString()}`}
            statusText={`${p.points || 0} pts · Paid`}
            statusTone="success"
          />
        ))}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-card rounded-2xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider">
                <th className="px-4 py-3 font-medium">Teacher</th>
                <th className="px-4 py-3 font-medium">Staff ID</th>
                <th className="px-4 py-3 font-medium">Department</th>
                <th className="px-4 py-3 font-medium">Month</th>
                <th className="px-4 py-3 font-medium text-right">Points</th>
                <th className="px-4 py-3 font-medium text-right">Bonus</th>
                <th className="px-4 py-3 font-medium">Payment Date</th>
                <th className="px-4 py-3 font-medium">Reference</th>
                <th className="px-4 py-3 font-medium">Paid By</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr><td colSpan={11} className="px-4 py-8 text-center text-muted-foreground">Loading...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={11} className="px-4 py-8 text-center text-muted-foreground">
                  <Wallet className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
                  No payment records found.
                </td></tr>
              ) : filtered.map(p => (
                <tr key={p.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">{p.staff_name?.[0]?.toUpperCase()}</div>
                      <span className="font-medium">{p.staff_name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground text-xs">{p.staff_id || '—'}</td>
                  <td className="px-4 py-3 text-muted-foreground text-xs">{p.department || '—'}</td>
                  <td className="px-4 py-3 text-xs">{formatMonth(p.month_key)}</td>
                  <td className="px-4 py-3 text-right font-bold">{p.points || 0}</td>
                  <td className="px-4 py-3 text-right font-bold text-foreground">₦{(p.bonus_amount || 0).toLocaleString()}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{formatSafeDate(p.payment_date)}</td>
                  <td className="px-4 py-3"><span className="font-mono text-xs text-primary">{p.reference_number || '—'}</span></td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{p.paid_by_name || '—'}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400">✓ Paid</span>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground max-w-[150px] truncate" title={p.admin_note}>{p.admin_note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}