import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Wallet, Plus, Minus, RotateCcw, Check, X, DollarSign, Download, X as XIcon, Loader2, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { calculateBonusAmount, getCurrentMonthKey, adminAdjustPoints, adminResetMonthly, adminApproveRequest, adminRejectRequest, adminMarkPaid } from '@/lib/performanceRewards';
import PageHeader from '@/components/shared/PageHeader';
import { AppSearchFilterBar } from '@/components/mobile';

function formatMonth(monthKey) {
  if (!monthKey) return '';
  const [y, m] = monthKey.split('-');
  return new Date(y, m - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

const REQUEST_STATUS = {
  pending: { label: 'Pending', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400' },
  approved: { label: 'Approved', cls: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-400' },
  rejected: { label: 'Rejected', cls: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400' },
  paid: { label: 'Paid', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400' },
};

export default function AdminPerformance() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const currentMonth = getCurrentMonthKey();
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null);
  const [expandedRow, setExpandedRow] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  const { data: staff = [] } = useQuery({ queryKey: ['staff'], queryFn: () => base44.entities.StaffMember.list() });
  const { data: allLogs = [] } = useQuery({ queryKey: ['allPointLogs'], queryFn: () => base44.entities.PointLog.list() });
  const { data: bonusRequests = [] } = useQuery({ queryKey: ['allBonusRequests'], queryFn: () => base44.entities.BonusRequest.list() });
  const { data: bankDetails = [] } = useQuery({ queryKey: ['allBankDetails'], queryFn: () => base44.entities.TeacherBankDetail.list() });
  const { data: payments = [] } = useQuery({ queryKey: ['allPayments'], queryFn: () => base44.entities.PaymentHistory.list() });
  const { data: config = [] } = useQuery({ queryKey: ['rewardConfig'], queryFn: () => base44.entities.RewardConfig.list() });
  const { data: adminLogs = [] } = useQuery({ queryKey: ['adminActionLogs'], queryFn: () => base44.entities.AdminActionLog.list() });

  /** @type {Record<string, any>} */
  const cfg = config[0] || {};

  const teacherRows = useMemo(() => {
    return staff.map(s => {
      const logs = allLogs.filter(l => l.staff_user_id === s.user_id);
      const monthPoints = logs.filter(l => l.month_key === selectedMonth).reduce((sum, l) => sum + (l.points || 0), 0);
      const lifetimePoints = logs.reduce((sum, l) => sum + (l.points || 0), 0);
      const bonus = calculateBonusAmount(monthPoints, cfg.bonus_levels || []);
      const bank = bankDetails.find(b => b.staff_user_id === s.user_id);
      const request = bonusRequests.find(r => r.staff_user_id === s.user_id && r.month_key === selectedMonth);
      const teacherPayments = payments.filter(p => p.staff_user_id === s.user_id).sort((a, b) => new Date(b.payment_date).getTime() - new Date(a.payment_date).getTime());
      return { staff: s, monthPoints, lifetimePoints, bonus, bank, request, payments: teacherPayments };
    }).filter(row => !search || row.staff.full_name?.toLowerCase().includes(search.toLowerCase()));
  }, [staff, allLogs, bonusRequests, bankDetails, payments, cfg, selectedMonth, search]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['allPointLogs'] });
    queryClient.invalidateQueries({ queryKey: ['allBonusRequests'] });
    queryClient.invalidateQueries({ queryKey: ['allPayments'] });
    queryClient.invalidateQueries({ queryKey: ['adminActionLogs'] });
  };

  const handleAction = async (actionFn, successMsg) => {
    setActionLoading(true);
    try {
      const result = await actionFn();
      if (result && result.error) {
        toast.error(result.error);
      } else {
        invalidateAll();
        setModal(null);
        toast.success(successMsg);
      }
    } catch {
      toast.error('Action failed');
    }
    setActionLoading(false);
  };

  const exportCSV = () => {
    const headers = ['Teacher', 'Month', 'Month Points', 'Lifetime Points', 'Bonus Amount', 'Bank', 'Account Number', 'Request Status'];
    const rows = teacherRows.map(r => [
      r.staff.full_name || '',
      formatMonth(selectedMonth),
      r.monthPoints,
      r.lifetimePoints,
      r.bonus,
      r.bank?.bank_name || '',
      r.bank?.account_number || '',
      r.request?.status || 'No Request',
    ]);
    const csv = [headers, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bonus-report-${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Report exported');
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Performance Reward Management" subtitle="Manage teacher performance, bonuses, and payments"
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={exportCSV}><Download className="w-4 h-4 mr-1" />Export Report</Button>
            <Button asChild variant="outline" size="sm"><Link to="/admin/reward-settings"><Wallet className="w-4 h-4 mr-1" />Settings</Link></Button>
          </div>
        }
      />

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <AppSearchFilterBar
            value={search}
            onChange={setSearch}
            placeholder="Search teacher..."
          />
        </div>
        <Input type="month" value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)} className="sm:w-44 h-11 rounded-full" />
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-card rounded-2xl border border-border p-3.5"><p className="text-xs text-muted-foreground">Total Teachers</p><p className="text-xl font-bold tabular-nums">{staff.length}</p></div>
        <div className="bg-card rounded-2xl border border-border p-3.5"><p className="text-xs text-muted-foreground">Pending Requests</p><p className="text-xl font-bold text-amber-600 tabular-nums">{bonusRequests.filter(r => r.status === 'pending' && r.month_key === selectedMonth).length}</p></div>
        <div className="bg-card rounded-2xl border border-border p-3.5"><p className="text-xs text-muted-foreground">Total Bonus ({formatMonth(selectedMonth)})</p><p className="text-xl font-bold tabular-nums">₦{teacherRows.reduce((s, r) => s + r.bonus, 0).toLocaleString()}</p></div>
        <div className="bg-card rounded-2xl border border-border p-3.5"><p className="text-xs text-muted-foreground">Paid This Month</p><p className="text-xl font-bold text-emerald-600 tabular-nums">{payments.filter(p => p.month_key === selectedMonth).length}</p></div>
      </div>

      {/* Mobile Teacher Performance Cards */}
      <div className="md:hidden space-y-2.5">
        {teacherRows.length === 0 ? (
          <div className="bg-card rounded-2xl border border-border p-10 text-center text-sm text-muted-foreground">No teachers found.</div>
        ) : teacherRows.map(row => (
          <div key={row.staff.id} className="bg-card rounded-2xl border border-border p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-sm text-foreground truncate">{row.staff.full_name}</p>
                <p className="text-xs text-muted-foreground truncate mt-0.5">
                  {`${row.monthPoints} mo pts · ${row.lifetimePoints} total pts`}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-base font-bold text-foreground tabular-nums">₦{row.bonus.toLocaleString()}</p>
                {row.request && (
                  <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium mt-1 ${REQUEST_STATUS[row.request.status].cls}`}>
                    {REQUEST_STATUS[row.request.status].label}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" className="flex-1 rounded-full h-9 text-emerald-700" onClick={() => setModal({ type: 'add', row })}>
                <Plus className="w-3.5 h-3.5 mr-1" /> Add
              </Button>
              <Button size="sm" variant="outline" className="flex-1 rounded-full h-9 text-red-600" onClick={() => setModal({ type: 'deduct', row })}>
                <Minus className="w-3.5 h-3.5 mr-1" /> Deduct
              </Button>
              <Button size="icon" variant="outline" className="rounded-full h-9 w-9 text-amber-600 shrink-0" aria-label={`Reset points for ${row.staff.full_name}`} onClick={() => setModal({ type: 'reset', row })}>
                <RotateCcw className="w-3.5 h-3.5" />
              </Button>
            </div>
            {row.request && row.request.status === 'pending' && (
              <div className="flex gap-2 pt-1 border-t border-border">
                <Button size="sm" className="flex-1 rounded-full h-9 bg-emerald-600 hover:bg-emerald-700" onClick={() => setModal({ type: 'approve', row })}>
                  <Check className="w-3.5 h-3.5 mr-1" /> Approve
                </Button>
                <Button size="sm" variant="outline" className="flex-1 rounded-full h-9 text-red-600" onClick={() => setModal({ type: 'reject', row })}>
                  <X className="w-3.5 h-3.5 mr-1" /> Reject
                </Button>
              </div>
            )}
            {row.request && row.request.status === 'approved' && (
              <Button size="sm" className="w-full rounded-full h-9 bg-emerald-600 hover:bg-emerald-700" onClick={() => setModal({ type: 'pay', row })}>
                <DollarSign className="w-3.5 h-3.5 mr-1" /> Mark as Paid
              </Button>
            )}
          </div>
        ))}
      </div>

      {/* Desktop Teacher Table */}
      <div className="hidden md:block bg-card rounded-2xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider">
                <th className="px-4 py-3 font-medium">Teacher</th>
                <th className="px-4 py-3 font-medium text-right">Month Pts</th>
                <th className="px-4 py-3 font-medium text-right">Life Pts</th>
                <th className="px-4 py-3 font-medium text-right">Bonus</th>
                <th className="px-4 py-3 font-medium">Bank Details</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {teacherRows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">No teachers found.</td></tr>
              ) : teacherRows.map((row) => {
                const isExpanded = expandedRow === row.staff.id;
                return (
                  <React.Fragment key={row.staff.id}>
                    <tr className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3">
                        <button onClick={() => setExpandedRow(isExpanded ? null : row.staff.id)} className="flex items-center gap-2 text-left">
                          {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                          <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">{row.staff.full_name?.[0]?.toUpperCase()}</div>
                          <div>
                            <p className="font-medium">{row.staff.full_name}</p>
                            <p className="text-xs text-muted-foreground">{row.staff.email}</p>
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right font-bold">{row.monthPoints}</td>
                      <td className="px-4 py-3 text-right text-muted-foreground">{row.lifetimePoints}</td>
                      <td className="px-4 py-3 text-right font-bold text-foreground">₦{row.bonus.toLocaleString()}</td>
                      <td className="px-4 py-3">
                        {row.bank ? (
                          <div className="text-xs"><p className="font-medium">{row.bank.bank_name}</p><p className="text-muted-foreground">{row.bank.account_number}</p></div>
                        ) : <span className="text-xs text-muted-foreground">Not provided</span>}
                      </td>
                      <td className="px-4 py-3">
                        {row.request ? (
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${REQUEST_STATUS[row.request.status].cls}`}>{REQUEST_STATUS[row.request.status].label}</span>
                        ) : <span className="text-xs text-muted-foreground">No request</span>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1">
                          <button title="Add Points" onClick={() => setModal({ type: 'add', row })} className="w-8 h-8 flex items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-500/10"><Plus className="w-4 h-4" /></button>
                          <button title="Deduct Points" onClick={() => setModal({ type: 'deduct', row })} className="w-8 h-8 flex items-center justify-center rounded-lg bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-500/10"><Minus className="w-4 h-4" /></button>
                          <button title="Reset Monthly" onClick={() => setModal({ type: 'reset', row })} className="w-8 h-8 flex items-center justify-center rounded-lg bg-amber-50 text-amber-600 hover:bg-amber-100 dark:bg-amber-500/10"><RotateCcw className="w-4 h-4" /></button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-muted/20">
                        <td colSpan={7} className="px-4 py-4">
                          <div className="space-y-3 ml-6">
                            {/* Request actions */}
                            {row.request && (
                              <div className="flex flex-wrap items-center gap-2 p-3 rounded-lg bg-card border border-border">
                                <span className="text-sm font-medium">Bonus Request: ₦{row.request.bonus_amount?.toLocaleString()} ({REQUEST_STATUS[row.request.status].label})</span>
                                {row.request.status === 'pending' && (
                                  <>
                                    <Button size="sm" onClick={() => setModal({ type: 'approve', row })} className="bg-emerald-600 hover:bg-emerald-700"><Check className="w-3.5 h-3.5 mr-1" />Approve</Button>
                                    <Button size="sm" variant="outline" onClick={() => setModal({ type: 'reject', row })} className="text-red-600 border-red-200 hover:bg-red-50"><X className="w-3.5 h-3.5 mr-1" />Reject</Button>
                                  </>
                                )}
                                {row.request.status === 'approved' && (
                                  <Button size="sm" onClick={() => setModal({ type: 'pay', row })} className="bg-emerald-600 hover:bg-emerald-700"><DollarSign className="w-3.5 h-3.5 mr-1" />Mark as Paid</Button>
                                )}
                              </div>
                            )}
                            {/* Payment history */}
                            <div>
                              <p className="text-xs font-semibold text-muted-foreground uppercase mb-2">Payment History</p>
                              {row.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
                                <div className="space-y-1.5">
                                  {row.payments.map(p => (
                                    <div key={p.id} className="flex items-center justify-between text-sm bg-card border border-border rounded-lg px-3 py-2">
                                      <span className="text-muted-foreground">{formatMonth(p.month_key)}</span>
                                      <span className="font-bold">₦{(p.bonus_amount || 0).toLocaleString()}</span>
                                      <span className="text-xs text-muted-foreground">{p.payment_date ? format(new Date(p.payment_date), 'dd MMM yyyy') : ''}</span>
                                      <span className="font-mono text-xs text-primary">{p.reference_number}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Action Log */}
      {adminLogs.length > 0 && (
        <div className="bg-card rounded-xl border border-border p-5">
          <h3 className="font-semibold text-foreground text-sm mb-3">Recent Admin Actions</h3>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {[...adminLogs].sort((a, b) => new Date(b.created_date).getTime() - new Date(a.created_date).getTime()).slice(0, 10).map(log => (
              <div key={log.id} className="flex items-center gap-2 text-xs">
                <span className="font-medium text-foreground">{log.admin_name}</span>
                <span className="text-muted-foreground">{log.action.replace(/_/g, ' ')}</span>
                {log.target_staff_name && <span className="text-muted-foreground">→ {log.target_staff_name}</span>}
                {log.details && <span className="text-muted-foreground truncate">{log.details}</span>}
                <span className="text-muted-foreground ml-auto whitespace-nowrap">{format(new Date(log.created_date), 'dd MMM HH:mm')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Modals */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setModal(null)} />
          <div className="relative bg-card rounded-2xl border border-border shadow-2xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-lg text-foreground">
                {modal.type === 'add' && 'Add Bonus Points'}
                {modal.type === 'deduct' && 'Deduct Points'}
                {modal.type === 'reset' && 'Reset Monthly Points'}
                {modal.type === 'approve' && 'Approve Bonus Request'}
                {modal.type === 'reject' && 'Reject Bonus Request'}
                {modal.type === 'pay' && 'Mark as Paid'}
              </h3>
              <button onClick={() => setModal(null)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-muted"><XIcon className="w-4 h-4" /></button>
            </div>
            <p className="text-sm text-muted-foreground mb-4">Teacher: <span className="font-medium text-foreground">{modal.row.staff.full_name}</span></p>

            {(modal.type === 'add' || modal.type === 'deduct') && <PointsForm modal={modal} setModal={setModal} currentUser={currentUser} onAction={handleAction} loading={actionLoading} />}
            {modal.type === 'reset' && <ResetForm modal={modal} setModal={setModal} currentUser={currentUser} onAction={handleAction} loading={actionLoading} selectedMonth={selectedMonth} />}
            {modal.type === 'approve' && <ApproveForm modal={modal} setModal={setModal} currentUser={currentUser} onAction={handleAction} loading={actionLoading} />}
            {modal.type === 'reject' && <RejectForm modal={modal} setModal={setModal} currentUser={currentUser} onAction={handleAction} loading={actionLoading} />}
            {modal.type === 'pay' && <PayForm modal={modal} setModal={setModal} currentUser={currentUser} onAction={handleAction} loading={actionLoading} />}
          </div>
        </div>
      )}
    </div>
  );
}

function PointsForm({ modal, setModal, currentUser, onAction, loading }) {
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const isAdd = modal.type === 'add';
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label>Points to {isAdd ? 'Add' : 'Deduct'}</Label>
        <Input type="number" min="1" value={points} onChange={e => setPoints(e.target.value)} placeholder="Enter points..." />
      </div>
      <div className="space-y-1.5">
        <Label>Reason</Label>
        <Input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason for adjustment..." />
      </div>
      <div className="flex gap-2 pt-2">
        <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Cancel</Button>
        <Button className={`flex-1 ${isAdd ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'}`} disabled={loading || !points} onClick={() => onAction(() => adminAdjustPoints(currentUser, modal.row.staff.user_id, modal.row.staff.full_name, points, reason, modal.type), `${isAdd ? 'Added' : 'Deducted'} ${points} points`)}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}{isAdd ? 'Add' : 'Deduct'} Points
        </Button>
      </div>
    </div>
  );
}

function ResetForm({ modal, setModal, currentUser, onAction, loading, selectedMonth }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">This will reset all points for <span className="font-medium text-foreground">{modal.row.staff.full_name}</span> for {formatMonth(selectedMonth)}. A log entry will be created.</p>
      <div className="flex gap-2 pt-2">
        <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Cancel</Button>
        <Button className="flex-1 bg-amber-600 hover:bg-amber-700" disabled={loading} onClick={() => onAction(() => adminResetMonthly(currentUser, modal.row.staff.user_id, modal.row.staff.full_name, selectedMonth), 'Monthly points reset')}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RotateCcw className="w-4 h-4 mr-2" />}Reset Points
        </Button>
      </div>
    </div>
  );
}

function ApproveForm({ modal, setModal, currentUser, onAction, loading }) {
  const [note, setNote] = useState('');
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Approve bonus of <span className="font-bold text-foreground">₦{modal.row.request?.bonus_amount?.toLocaleString()}</span> for {modal.row.staff.full_name}?</p>
      <div className="space-y-1.5">
        <Label>Admin Note (optional)</Label>
        <Input value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note..." />
      </div>
      <div className="flex gap-2 pt-2">
        <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Cancel</Button>
        <Button className="flex-1 bg-emerald-600 hover:bg-emerald-700" disabled={loading} onClick={() => onAction(() => adminApproveRequest(currentUser, modal.row.request.id, note), 'Bonus request approved')}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Check className="w-4 h-4 mr-2" />}Approve
        </Button>
      </div>
    </div>
  );
}

function RejectForm({ modal, setModal, currentUser, onAction, loading }) {
  const [note, setNote] = useState('');
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Reject bonus request for {modal.row.staff.full_name}?</p>
      <div className="space-y-1.5">
        <Label>Reason (optional)</Label>
        <Input value={note} onChange={e => setNote(e.target.value)} placeholder="Reason for rejection..." />
      </div>
      <div className="flex gap-2 pt-2">
        <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Cancel</Button>
        <Button className="flex-1 bg-red-600 hover:bg-red-700" disabled={loading} onClick={() => onAction(() => adminRejectRequest(currentUser, modal.row.request.id, note), 'Bonus request rejected')}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <X className="w-4 h-4 mr-2" />}Reject
        </Button>
      </div>
    </div>
  );
}

function PayForm({ modal, setModal, currentUser, onAction, loading }) {
  const [refNum, setRefNum] = useState('');
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Mark bonus of <span className="font-bold text-foreground">₦{modal.row.request?.bonus_amount?.toLocaleString()}</span> as paid to {modal.row.staff.full_name}?</p>
      <div className="p-3 rounded-lg bg-muted/50 space-y-1.5 text-sm">
        <div className="flex justify-between"><span className="text-muted-foreground">Bank</span><span className="font-medium">{modal.row.request?.bank_name}</span></div>
        <div className="flex justify-between"><span className="text-muted-foreground">Account</span><span className="font-medium">{modal.row.request?.account_number}</span></div>
        <div className="flex justify-between"><span className="text-muted-foreground">Name</span><span className="font-medium">{modal.row.request?.account_name}</span></div>
      </div>
      <div className="space-y-1.5">
        <Label>Reference Number (optional)</Label>
        <Input value={refNum} onChange={e => setRefNum(e.target.value)} placeholder="Auto-generated if left blank" />
      </div>
      <div className="flex gap-2 pt-2">
        <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Cancel</Button>
        <Button className="flex-1 bg-emerald-600 hover:bg-emerald-700" disabled={loading} onClick={() => onAction(() => adminMarkPaid(currentUser, modal.row.request.id, refNum), 'Payment marked as paid')}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <DollarSign className="w-4 h-4 mr-2" />}Mark as Paid
        </Button>
      </div>
    </div>
  );
}