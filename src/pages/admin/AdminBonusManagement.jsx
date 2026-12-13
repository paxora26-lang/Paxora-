import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Check, X, DollarSign, X as XIcon, Loader2, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { format, isValid } from 'date-fns';
import { adminApproveRequest, adminRejectRequest, adminMarkPaid } from '@/lib/performanceRewards';
import PageHeader from '@/components/shared/PageHeader';
import { AppSegmentedTabs, AppSearchFilterBar } from '@/components/mobile';

function formatSafeDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  return isValid(d) ? format(d, 'dd MMM yyyy') : '—';
}

function formatMonth(monthKey) {
  if (!monthKey) return '';
  const [y, m] = monthKey.split('-');
  return new Date(y, m - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

const TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'paid', label: 'Paid' },
  { key: 'rejected', label: 'Rejected' },
];

export default function AdminBonusManagement() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('pending');
  const [modal, setModal] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [search, setSearch] = useState('');

  const { data: bonusRequests = [] } = useQuery({ queryKey: ['allBonusRequests'], queryFn: () => base44.entities.BonusRequest.list() });
  const { data: staff = [] } = useQuery({ queryKey: ['staff'], queryFn: () => base44.entities.StaffMember.list() });
  const { data: allLogs = [] } = useQuery({ queryKey: ['allPointLogs'], queryFn: () => base44.entities.PointLog.list() });
  const { data: config = [] } = useQuery({ queryKey: ['rewardConfig'], queryFn: () => base44.entities.RewardConfig.list() });

  const cfg = config[0] || {};

  const staffMap = useMemo(() => {
    /** @type {Record<string, any>} */
    const map = {};
    staff.forEach(s => { map[s.user_id] = s; });
    return map;
  }, [staff]);

  /** @type {import('@/types/base44').EntityRecord[]} */
  const enrichedRequests = useMemo(() => {
    return bonusRequests.map(r => {
      const sm = staffMap[r.staff_user_id];
      const logs = allLogs.filter(l => l.staff_user_id === r.staff_user_id && l.month_key === r.month_key);
      const monthPoints = logs.reduce((s, l) => s + (l.points || 0), 0);
      return {
        ...r,
        staff_id: r.staff_id || sm?.email || '',
        department: r.department || '',
        current_month_points: monthPoints,
      };
    });
  }, [bonusRequests, staffMap, allLogs]);

  const filteredRequests = useMemo(() => {
    let list = enrichedRequests.filter(r => r.status === activeTab);
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(r =>
        r.staff_name?.toLowerCase().includes(q) ||
        r.staff_id?.toLowerCase().includes(q) ||
        r.department?.toLowerCase().includes(q) ||
        r.month_key?.includes(q)
      );
    }
    return list.sort((a, b) => (new Date(b.request_date || b.created_date || 0).getTime() || 0) - (new Date(a.request_date || a.created_date || 0).getTime() || 0));
  }, [enrichedRequests, activeTab, search]);

  const tabCounts = useMemo(() => {
    const counts = { pending: 0, approved: 0, paid: 0, rejected: 0 };
    enrichedRequests.forEach(r => { if (counts[r.status] !== undefined) counts[r.status]++; });
    return counts;
  }, [enrichedRequests]);

  const invalidateAll = () => {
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
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Teacher Bonus Management" subtitle="Approve, reject, and process teacher bonus payments"
        actions={<Button asChild variant="outline" size="sm"><Link to="/admin/payments"><DollarSign className="w-4 h-4 mr-1" />Payment History</Link></Button>}
      />

      {/* Tabs */}
      <AppSegmentedTabs
        value={activeTab}
        onChange={(v) => { setActiveTab(v); setSearch(''); }}
        items={TABS.map(t => ({ value: t.key, label: t.label, count: tabCounts[t.key] || 0 }))}
      />

      {/* Search */}
      <AppSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search teacher, staff ID, department, or month..."
      />

      {/* Mobile Bonus Request Cards */}
      <div className="md:hidden space-y-2.5">
        {filteredRequests.length === 0 ? (
          <div className="bg-card rounded-2xl border border-border p-10 text-center text-sm text-muted-foreground">
            No {TABS.find(t => t.key === activeTab)?.label.toLowerCase()} requests found.
          </div>
        ) : filteredRequests.map(r => (
          <div key={r.id} className="bg-card rounded-2xl border border-border p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-sm text-foreground truncate">{r.staff_name}</p>
                <p className="text-xs text-muted-foreground truncate mt-0.5">
                  {[formatMonth(r.month_key), `${r.total_points || r.current_month_points || 0} pts`, formatSafeDate(r.request_date)].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-base font-bold text-foreground tabular-nums">₦{(r.bonus_amount || 0).toLocaleString()}</p>
                <div className="mt-1"><StatusPill status={r.status} /></div>
              </div>
            </div>
            {(r.bank_name || r.account_number) && (
              <p className="text-xs text-muted-foreground truncate">
                {[r.bank_name, r.account_number, r.account_name].filter(Boolean).join(' · ')}
              </p>
            )}
            <div className="flex items-center gap-2 pt-1">
              {r.status === 'pending' && (
                <>
                  <Button size="sm" className="flex-1 rounded-full h-9 bg-emerald-600 hover:bg-emerald-700" onClick={() => setModal({ type: 'approve', request: r })}>
                    <Check className="w-3.5 h-3.5 mr-1" /> Approve
                  </Button>
                  <Button size="sm" variant="outline" className="flex-1 rounded-full h-9 text-red-600 border-red-200 hover:bg-red-50" onClick={() => setModal({ type: 'reject', request: r })}>
                    <X className="w-3.5 h-3.5 mr-1" /> Reject
                  </Button>
                </>
              )}
              {r.status === 'approved' && (
                <Button size="sm" className="flex-1 rounded-full h-9 bg-emerald-600 hover:bg-emerald-700" onClick={() => setModal({ type: 'pay', request: r })}>
                  <DollarSign className="w-3.5 h-3.5 mr-1" /> Mark Paid
                </Button>
              )}
              <Button size="sm" variant="outline" className="rounded-full h-9" onClick={() => setModal({ type: 'view', request: r })}>
                <Eye className="w-3.5 h-3.5 mr-1" /> Details
              </Button>
            </div>
          </div>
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
                <th className="px-4 py-3 font-medium text-right">Points</th>
                <th className="px-4 py-3 font-medium text-right">Bonus</th>
                <th className="px-4 py-3 font-medium">Bank Details</th>
                <th className="px-4 py-3 font-medium">Request Date</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredRequests.length === 0 ? (
                <tr><td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">No {TABS.find(t => t.key === activeTab)?.label.toLowerCase()} found.</td></tr>
              ) : filteredRequests.map(r => (
                <tr key={r.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">{r.staff_name?.[0]?.toUpperCase()}</div>
                      <span className="font-medium">{r.staff_name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground text-xs">{r.staff_id || '—'}</td>
                  <td className="px-4 py-3 text-muted-foreground text-xs">{r.department || '—'}</td>
                  <td className="px-4 py-3 text-right font-bold">{r.total_points || r.current_month_points || 0}</td>
                  <td className="px-4 py-3 text-right font-bold text-foreground">₦{(r.bonus_amount || 0).toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <div className="text-xs">
                      <p className="font-medium">{r.bank_name}</p>
                      <p className="text-muted-foreground">{r.account_number}</p>
                      <p className="text-muted-foreground">{r.account_name}</p>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{formatSafeDate(r.request_date)}</td>
                  <td className="px-4 py-3">
                    <StatusPill status={r.status} />
                    {r.status === 'paid' && r.paid_date && <p className="text-xs text-muted-foreground mt-0.5">{formatSafeDate(r.paid_date)}</p>}
                    {r.status === 'paid' && r.reference_number && <p className="text-xs text-primary font-mono mt-0.5">{r.reference_number}</p>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-center gap-1">
                      {r.status === 'pending' && (
                        <>
                          <button title="Approve" onClick={() => setModal({ type: 'approve', request: r })} className="w-8 h-8 flex items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-500/10"><Check className="w-4 h-4" /></button>
                          <button title="Reject" onClick={() => setModal({ type: 'reject', request: r })} className="w-8 h-8 flex items-center justify-center rounded-lg bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-500/10"><X className="w-4 h-4" /></button>
                          <button title="View Details" onClick={() => setModal({ type: 'view', request: r })} className="w-8 h-8 flex items-center justify-center rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-500/10"><Eye className="w-4 h-4" /></button>
                        </>
                      )}
                      {r.status === 'approved' && (
                        <>
                          <button title="Mark as Paid" onClick={() => setModal({ type: 'pay', request: r })} className="w-8 h-8 flex items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-500/10"><DollarSign className="w-4 h-4" /></button>
                          <button title="View Details" onClick={() => setModal({ type: 'view', request: r })} className="w-8 h-8 flex items-center justify-center rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-500/10"><Eye className="w-4 h-4" /></button>
                        </>
                      )}
                      {(r.status === 'paid' || r.status === 'rejected') && (
                        <button title="View Details" onClick={() => setModal({ type: 'view', request: r })} className="w-8 h-8 flex items-center justify-center rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-500/10"><Eye className="w-4 h-4" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setModal(null)} />
          <div className="relative bg-card rounded-2xl border border-border shadow-2xl max-w-md w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-lg text-foreground">
                {modal.type === 'approve' && 'Approve Bonus Request'}
                {modal.type === 'reject' && 'Reject Bonus Request'}
                {modal.type === 'pay' && 'Mark as Paid'}
                {modal.type === 'view' && 'Request Details'}
              </h3>
              <button onClick={() => setModal(null)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-muted"><XIcon className="w-4 h-4" /></button>
            </div>

            {modal.type === 'view' && <ViewDetails request={modal.request} />}

            {modal.type === 'approve' && <ApproveForm setModal={setModal} request={modal.request} currentUser={currentUser} onAction={handleAction} loading={actionLoading} />}
            {modal.type === 'reject' && <RejectForm setModal={setModal} request={modal.request} currentUser={currentUser} onAction={handleAction} loading={actionLoading} />}
            {modal.type === 'pay' && <PayForm setModal={setModal} request={modal.request} currentUser={currentUser} onAction={handleAction} loading={actionLoading} />}
          </div>
        </div>
      )}
    </div>
  );
}

function StatusPill({ status }) {
  const map = {
    pending: { label: 'Pending', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400' },
    approved: { label: 'Approved', cls: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-400' },
    rejected: { label: 'Rejected', cls: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400' },
    paid: { label: 'Paid', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400' },
  };
  const s = map[status] || map.pending;
  return <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${s.cls}`}>{s.label}</span>;
}

function ViewDetails({ request: r }) {
  const rows = [
    { label: 'Teacher', value: r.staff_name },
    { label: 'Staff ID', value: r.staff_id || '—' },
    { label: 'Department', value: r.department || '—' },
    { label: 'Month', value: formatMonth(r.month_key) },
    { label: 'Points', value: r.total_points },
    { label: 'Bonus Amount', value: `₦${(r.bonus_amount || 0).toLocaleString()}` },
    { label: 'Bank', value: r.bank_name },
    { label: 'Account Number', value: r.account_number },
    { label: 'Account Name', value: r.account_name },
    { label: 'Request Date', value: formatSafeDate(r.request_date) },
    { label: 'Status', value: r.status?.toUpperCase() },
  ];
  if (r.status === 'paid') {
    rows.push({ label: 'Paid Date', value: formatSafeDate(r.paid_date) });
    rows.push({ label: 'Reference', value: r.reference_number || '—' });
  }
  if (r.admin_note) rows.push({ label: 'Admin Note', value: r.admin_note });
  return (
    <div className="space-y-2.5">
      {rows.map((row, i) => (
        <div key={i} className="flex justify-between text-sm">
          <span className="text-muted-foreground">{row.label}</span>
          <span className="font-medium text-foreground text-right">{row.value}</span>
        </div>
      ))}
    </div>
  );
}

function ApproveForm({ setModal, request, currentUser, onAction, loading }) {
  const [note, setNote] = useState('');
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Approve bonus of <span className="font-bold text-foreground">₦{request?.bonus_amount?.toLocaleString()}</span> for {request?.staff_name}?</p>
      <div className="space-y-1.5">
        <Label>Admin Note (optional)</Label>
        <Input value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note..." />
      </div>
      <div className="flex gap-2 pt-2">
        <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Cancel</Button>
        <Button className="flex-1 bg-emerald-600 hover:bg-emerald-700" disabled={loading} onClick={() => onAction(() => adminApproveRequest(currentUser, request.id, note), 'Bonus request approved')}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Check className="w-4 h-4 mr-2" />}Approve
        </Button>
      </div>
    </div>
  );
}

function RejectForm({ setModal, request, currentUser, onAction, loading }) {
  const [note, setNote] = useState('');
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Reject bonus request for {request?.staff_name}?</p>
      <div className="space-y-1.5">
        <Label>Reason (optional)</Label>
        <Input value={note} onChange={e => setNote(e.target.value)} placeholder="Reason for rejection..." />
      </div>
      <div className="flex gap-2 pt-2">
        <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Cancel</Button>
        <Button className="flex-1 bg-red-600 hover:bg-red-700" disabled={loading} onClick={() => onAction(() => adminRejectRequest(currentUser, request.id, note), 'Bonus request rejected')}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <X className="w-4 h-4 mr-2" />}Reject
        </Button>
      </div>
    </div>
  );
}

function PayForm({ setModal, request, currentUser, onAction, loading }) {
  const [refNum, setRefNum] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0]);
  const [note, setNote] = useState('');
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Confirm payment of <span className="font-bold text-foreground">₦{request?.bonus_amount?.toLocaleString()}</span> to {request?.staff_name}?</p>
      <div className="p-3 rounded-lg bg-muted/50 space-y-1.5 text-sm">
        <div className="flex justify-between"><span className="text-muted-foreground">Bank</span><span className="font-medium">{request?.bank_name}</span></div>
        <div className="flex justify-between"><span className="text-muted-foreground">Account</span><span className="font-medium">{request?.account_number}</span></div>
        <div className="flex justify-between"><span className="text-muted-foreground">Name</span><span className="font-medium">{request?.account_name}</span></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Payment Date</Label>
          <Input type="date" value={payDate} onChange={e => setPayDate(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Reference (optional)</Label>
          <Input value={refNum} onChange={e => setRefNum(e.target.value)} placeholder="Auto if blank" />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Payment Note (optional)</Label>
        <Input value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note..." />
      </div>
      <div className="flex gap-2 pt-2">
        <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Cancel</Button>
        <Button className="flex-1 bg-emerald-600 hover:bg-emerald-700" disabled={loading} onClick={() => onAction(() => adminMarkPaid(currentUser, request.id, refNum, payDate ? new Date(payDate).toISOString() : '', note), '✅ Payment Successfully Recorded')}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <DollarSign className="w-4 h-4 mr-2" />}Confirm Payment
        </Button>
      </div>
    </div>
  );
}