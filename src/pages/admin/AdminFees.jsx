import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Plus, Search, Pencil, Trash2, DollarSign, AlertCircle, CheckCircle2, Clock, Loader2, Receipt, Users, CreditCard, ChevronDown, ChevronRight } from 'lucide-react';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerFooter } from '@/components/ui/drawer';
import { AppSummaryCard, AppSearchFilterBar, AppSegmentedTabs } from '@/components/mobile';
import Paginator from '@/components/ui/Pagination';
import SessionSelect from '@/components/shared/SessionSelect';
import { useSessions } from '@/hooks/useSessions';
import { toast } from 'sonner';
import PageHeader from '@/components/shared/PageHeader';
import { runValidation, validateRequired, validateNumber } from '@/lib/validate';
import { logError } from '@/lib/systemLogger';
import { supabaseCount, supabaseRead } from '@/lib/supabaseClientRead';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { formatClassName } from '@/lib/classUtils';
import { apiFetch } from '@/lib/apiClient';
import { paymentRecordSchema } from '@/lib/schemas';

const PER_PAGE = 25;

function FieldError({ msg }) {
  if (!msg) return null;
  return <p className="text-xs text-destructive flex items-center gap-1 mt-1"><AlertCircle className="w-3 h-3" />{msg}</p>;
}

const STATUS_CONFIG = {
  paid:    { label: 'Paid',    className: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20' },
  partial: { label: 'Partial', className: 'bg-amber-500/10 text-amber-600 border-amber-500/20' },
  unpaid:  { label: 'Unpaid',  className: 'bg-destructive/10 text-destructive border-destructive/20' },
};

const EMPTY_FORM = {
  class_id: '', student_id: '', description: '', amount_due: '', amount_paid: '0',
  session: '', term: '', due_date: '', payment_date: '',
  payment_method: '', status: 'unpaid', notes: '',
};

const EMPTY_BULK = {
  class_id: '', description: '', amount_due: '', session: '', term: '', due_date: '',
};

export default function AdminFees() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterTerm, setFilterTerm] = useState('all');
  const [filterClass, setFilterClass] = useState('all');
  const [showDialog, setShowDialog] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [bulkErrors, setBulkErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Bulk fee assignment
  const [showBulk, setShowBulk] = useState(false);
  const [bulkForm, setBulkForm] = useState(EMPTY_BULK);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkSelected, setBulkSelected] = useState(new Set());
  const { activeSessionName } = useSessions();

  // Quick record payment
  const [payDialog, setPayDialog] = useState(null); // payment record
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payDate, setPayDate] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paying, setPaying] = useState(false);

  // Outstanding view & mobile UI state
  const [expandedStudent, setExpandedStudent] = useState(null);
  const [activeTab, setActiveTab] = useState('invoices');
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, filterStatus, filterTerm, filterClass]);

  const activeFilterCount = (filterClass !== 'all' ? 1 : 0) + (filterTerm !== 'all' ? 1 : 0) + (filterStatus !== 'all' ? 1 : 0);
  const schoolId = currentUser?.school_id;

  const { data: classes = [] } = useQuery({
    queryKey: ['classes', schoolId || 'none'],
    queryFn: () => base44.entities.Class.list('name', 200),
    enabled: !!schoolId,
  });

  // Server-computed aggregate fee summary (falls back to count-only / sample if server lacks service role)
  const { data: feeSummary } = useQuery({
    queryKey: ['fees-summary', schoolId || 'none'],
    queryFn: async () => {
      try {
        return await apiFetch('/api/admin/fees/summary');
      } catch {
        const [totalInvoices, unpaidCount, samplePayments] = await Promise.all([
          supabaseCount('Payment', { schoolId }),
          supabaseCount('Payment', { filter: { status: { $neq: 'paid' } }, schoolId }),
          supabaseRead('Payment', { sort: '-created_date', limit: 250, schoolId, select: 'id,student_id,description,amount_due,amount_paid,status,term,session,invoice_number' }),
        ]);
        let due = 0;
        let paid = 0;
        const map = {};
        for (const p of samplePayments || []) {
          const d = Number(p.amount_due || 0);
          const pd = Number(p.amount_paid || 0);
          due += d;
          paid += pd;
          if (p.status !== 'paid' && p.student_id) {
            const bal = Math.max(0, d - pd);
            if (bal > 0) {
              if (!map[p.student_id]) map[p.student_id] = { studentId: p.student_id, totalBalance: 0, count: 0, invoices: [] };
              map[p.student_id].totalBalance += bal;
              map[p.student_id].count += 1;
              map[p.student_id].invoices.push(p);
            }
          }
        }
        const outstandingTop = Object.values(map).sort((a, b) => b.totalBalance - a.totalBalance).slice(0, 100);
        const topIds = outstandingTop.map((o) => o.studentId);
        let stMap = {};
        if (topIds.length > 0) {
          const stRows = await supabaseRead('Student', { filter: { id: { $in: topIds } }, limit: topIds.length, schoolId, select: 'id,full_name,admission_number,class_id' });
          stMap = Object.fromEntries((stRows || []).map((s) => [s.id, s]));
        }
        return {
          totalDue: due,
          totalPaid: paid,
          totalOutstanding: Math.max(0, due - paid),
          unpaidCount,
          totalInvoices,
          outstandingStudentsCount: outstandingTop.length,
          outstandingTop: outstandingTop.map((o) => ({ ...o, student: stMap[o.studentId] || null })),
        };
      }
    },
    enabled: !!currentUser?.id && !!schoolId,
    staleTime: 30000,
  });

  // Server-side paginated invoice query with targeted student hydration
  const { data: pagedInvoices, isLoading } = useQuery({
    queryKey: ['payments-paginated', schoolId || 'none', page, debouncedSearch, filterStatus, filterTerm, filterClass],
    queryFn: async () => {
      /** @type {import('@/types/base44').EntityFilter} */
      const filter = {};
      if (filterStatus !== 'all') filter.status = filterStatus;
      if (filterTerm !== 'all') filter.term = filterTerm;

      if (filterClass !== 'all') {
        const classStudents = await supabaseRead('Student', {
          filter: { class_id: filterClass },
          limit: 500,
          schoolId,
          select: 'id',
        });
        const classIds = (classStudents || []).map((s) => s.id).filter(Boolean);
        if (classIds.length === 0) {
          return { records: [], total: 0, pageStudents: [] };
        }
        filter.student_id = { $in: classIds };
      }

      const orFilters = [];
      let searchOpts = {};
      if (debouncedSearch && debouncedSearch.trim()) {
        const q = debouncedSearch.trim().replace(/[(),*]/g, '');
        const matchingStudents = await base44.entities.Student.listPaginated({
          search: q,
          searchFields: ['full_name', 'admission_number'],
          page: 1,
          perPage: 60,
          select: 'id',
        });
        const matchedIds = (matchingStudents?.records || []).map((s) => s.id).filter(Boolean);
        if (matchedIds.length > 0) {
          orFilters.push(`or(invoice_number.ilike.*${q}*,description.ilike.*${q}*,student_id.in.(${matchedIds.join(',')}))`);
        } else {
          searchOpts = { search: q, searchFields: ['invoice_number', 'description'] };
        }
      }

      const paged = await base44.entities.Payment.listPaginated({
        filter,
        orFilters,
        sort: '-created_date',
        page,
        perPage: PER_PAGE,
        ...searchOpts,
      });

      const pageStudentIds = [...new Set((paged.records || []).map((p) => p.student_id).filter(Boolean))];
      let pageStudents = [];
      if (pageStudentIds.length > 0) {
        pageStudents = await supabaseRead('Student', {
          filter: { id: { $in: pageStudentIds } },
          limit: pageStudentIds.length,
          schoolId,
          select: 'id,full_name,admission_number,class_id',
        });
      }

      return {
        records: paged.records || [],
        total: paged.total || 0,
        pageStudents: pageStudents || [],
      };
    },
    enabled: !!currentUser?.id && !!schoolId,
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const filtered = pagedInvoices?.records || [];
  const totalInvoices = pagedInvoices?.total || 0;

  // On-demand class students for Create Invoice & Bulk Assign dialogs
  const { data: formClassStudents = [] } = useQuery({
    queryKey: ['fee-form-students', schoolId || 'none', form.class_id],
    queryFn: () => supabaseRead('Student', {
      filter: { class_id: form.class_id },
      sort: 'full_name',
      limit: 300,
      schoolId,
      select: 'id,full_name,admission_number,class_id',
    }),
    enabled: showDialog && !!form.class_id && !!schoolId,
    staleTime: 60000,
  });

  const { data: bulkClassStudents = [] } = useQuery({
    queryKey: ['fee-bulk-students', schoolId || 'none', bulkForm.class_id],
    queryFn: () => supabaseRead('Student', {
      filter: { class_id: bulkForm.class_id },
      sort: 'full_name',
      limit: 300,
      schoolId,
      select: 'id,full_name,admission_number,class_id',
    }),
    enabled: showBulk && !!bulkForm.class_id && !!schoolId,
    staleTime: 60000,
  });

  const outstandingByStudent = useMemo(() => feeSummary?.outstandingTop || [], [feeSummary]);

  const studentMap = useMemo(() => {
    const map = {};
    for (const s of pagedInvoices?.pageStudents || []) {
      if (s?.id) map[s.id] = s;
    }
    for (const item of outstandingByStudent) {
      if (item?.studentId && item?.student && !map[item.studentId]) {
        map[item.studentId] = { id: item.studentId, ...item.student };
      }
    }
    return map;
  }, [pagedInvoices?.pageStudents, outstandingByStudent]);

  const classMap = useMemo(() => Object.fromEntries(classes.map(c => [c.id, c])), [classes]);

  const totalDue = feeSummary?.totalDue || 0;
  const totalPaid = feeSummary?.totalPaid || 0;
  const totalOutstanding = feeSummary?.totalOutstanding ?? Math.max(0, totalDue - totalPaid);
  const unpaidCount = feeSummary?.unpaidCount || 0;
  const allInvoicesTotal = feeSummary?.totalInvoices ?? totalInvoices;

  const invalidateFees = () => {
    queryClient.invalidateQueries({ queryKey: ['payments-paginated'] });
    queryClient.invalidateQueries({ queryKey: ['fees-summary'] });
    queryClient.invalidateQueries({ queryKey: ['payments'] });
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, session: activeSessionName || '' });
    setFormErrors({});
    setShowDialog(true);
  };
  const openEdit = (payment) => {
    setEditingId(payment.id);
    setFormErrors({});
    // Find class_id from student
    const student = studentMap[payment.student_id];
    setForm({
      class_id: student?.class_id || '',
      student_id: payment.student_id || '',
      description: payment.description || '',
      amount_due: payment.amount_due ?? '',
      amount_paid: payment.amount_paid ?? '0',
      session: payment.session || '',
      term: payment.term || '',
      due_date: payment.due_date || '',
      payment_date: payment.payment_date || '',
      payment_method: payment.payment_method || '',
      status: payment.status || 'unpaid',
      notes: payment.notes || '',
    });
    setShowDialog(true);
  };

  const openPayDialog = (p) => {
    setPayDialog(p);
    setPayAmount('');
    setPayMethod('cash');
    setPayDate(new Date().toISOString().split('T')[0]);
    setPayNotes('');
  };

  const handleSave = async () => {
    const effectiveSession = form.session || activeSessionName;
    const { valid, errors } = runValidation({
      class_id:    validateRequired(form.class_id, 'Class'),
      student_id:  validateRequired(form.student_id, 'Student'),
      description: validateRequired(form.description, 'Description'),
      amount_due:  validateNumber(form.amount_due, 'Amount due', { min: 1 }),
      session:     validateRequired(effectiveSession, 'Session'),
      term:        validateRequired(form.term, 'Term'),
    });
    if (!valid) {
      setFormErrors(errors);
      toast.error(Object.values(errors)[0]);
      return;
    }
    setFormErrors({});
    setSaving(true);
    const amountDue = parseFloat(form.amount_due) || 0;
    const amountPaid = parseFloat(form.amount_paid) || 0;
    if (amountPaid < 0) {
      toast.error('Amount paid cannot be negative');
      setSaving(false);
      return;
    }
    let status = amountPaid >= amountDue ? 'paid' : amountPaid > 0 ? 'partial' : 'unpaid';
    const { class_id: _cid, ...formWithoutClass } = form;
    const data = {
      ...formWithoutClass,
      session: effectiveSession,
      amount_due: amountDue,
      amount_paid: amountPaid,
      status,
      ...(editingId ? {} : { invoice_number: `INV-${Date.now()}` }),
    };
    try {
      if (editingId) {
        await base44.entities.Payment.update(editingId, data);
        toast.success('Payment record updated');
      } else {
        await base44.entities.Payment.create(data);
        toast.success('Invoice created');
      }
      invalidateFees();
      setShowDialog(false);
    } catch (err) {
      logError('AdminFees:handleSave', err?.message || 'Failed to save invoice');
      toast.error('Failed to save invoice. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetId) return;
    setDeleting(true);
    try {
      await base44.entities.Payment.delete(deleteTargetId);
      invalidateFees();
      toast.success('Record deleted');
      setDeleteTargetId(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to delete record');
    } finally {
      setDeleting(false);
    }
  };

  const handleRecordPayment = async () => {
    const parsed = paymentRecordSchema.safeParse({
      amount: parseFloat(payAmount),
      payment_method: payMethod,
      payment_date: payDate || undefined,
      notes: payNotes || payDialog?.notes || '',
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Enter a valid amount');
      return;
    }
    setPaying(true);
    try {
      await apiFetch('/api/admin/payments/verify', {
        method: 'POST',
        body: JSON.stringify({
          payment_id: payDialog.id,
          ...parsed.data,
        }),
      });
      invalidateFees();
      toast.success(`₦${parsed.data.amount.toLocaleString()} payment recorded`);
      setPayDialog(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to record payment');
    } finally {
      setPaying(false);
    }
  };

  // Reset selection when class changes
  useEffect(() => { setBulkSelected(new Set()); }, [bulkForm.class_id]);

  const toggleBulkAll = () => {
    if (bulkSelected.size === bulkClassStudents.length) setBulkSelected(new Set());
    else setBulkSelected(new Set(bulkClassStudents.map(s => s.id)));
  };

  const handleBulkAssign = async () => {
    const effectiveBulkSession = bulkForm.session || activeSessionName;
    const { valid, errors } = runValidation({
      class_id:    validateRequired(bulkForm.class_id, 'Class'),
      description: validateRequired(bulkForm.description, 'Description'),
      amount_due:  validateNumber(bulkForm.amount_due, 'Amount due', { min: 1 }),
      session:     validateRequired(effectiveBulkSession, 'Session'),
      term:        validateRequired(bulkForm.term, 'Term'),
    });
    if (!valid) {
      setBulkErrors(errors);
      toast.error(Object.values(errors)[0]);
      return;
    }
    setBulkErrors({});
    const targets = bulkSelected.size > 0 ? bulkClassStudents.filter(s => bulkSelected.has(s.id)) : bulkClassStudents;
    if (targets.length === 0) { toast.error('No students found in this class'); return; }
    setBulkSaving(true);
    const amountDue = parseFloat(bulkForm.amount_due) || 0;
    const ts = Date.now();
    // Server-verified bulk create — school_id forced server-side by feesData.
    const invoices = targets.map(s => ({
      student_id: s.id,
      description: bulkForm.description,
      amount_due: amountDue,
      amount_paid: 0,
      session: effectiveBulkSession,
      term: bulkForm.term,
      due_date: bulkForm.due_date || '',
      status: 'unpaid',
      invoice_number: `INV-${ts}-${s.id.slice(-4)}`,
    }));
    try {
      await base44.entities.Payment.bulkCreate(invoices);
      invalidateFees();
      toast.success(`Fee invoices created for ${targets.length} student(s) in ${formatClassName(classMap[bulkForm.class_id])}`);
      setShowBulk(false);
      setBulkForm(EMPTY_BULK);
      setBulkSelected(new Set());
    } catch (err) {
      logError('AdminFees:handleBulkAssign', err?.message || 'Failed to bulk assign fees');
      toast.error(err?.message || 'Failed to create invoices. Please try again.');
    } finally {
      setBulkSaving(false);
    }
  };

  const collectionPct = totalDue > 0 ? Math.min(100, Math.round((totalPaid / totalDue) * 100)) : 0;

  return (
    <div className="space-y-5">
      <PageHeader title="Fees Management" subtitle="Manage student invoices and payment records"
        actions={
          <div className="hidden md:flex gap-2 flex-wrap">
            <Button variant="outline" onClick={() => setShowBulk(true)}>
              <Users className="w-4 h-4 mr-2" /> Bulk Assign Fees
            </Button>
            <Button onClick={openCreate}>
              <Plus className="w-4 h-4 mr-2" /> New Invoice
            </Button>
          </div>
        }
      />

      {/* Mobile Hero Summary Card */}
      <div className="md:hidden">
        <AppSummaryCard
          label="Total Collected"
          value={`₦${totalPaid.toLocaleString()}`}
          subtitle={`₦${totalDue.toLocaleString()} total invoiced`}
          metrics={[
            { label: 'Outstanding', value: `₦${totalOutstanding.toLocaleString()}` },
            { label: 'Unpaid / Partial', value: unpaidCount },
          ]}
          progress={{
            percent: collectionPct,
            label: 'Collection rate',
            rightLabel: `${collectionPct}%`,
          }}
          actions={[
            { label: 'New Invoice', icon: Plus, onClick: openCreate, variant: 'primary' },
            { label: 'Bulk Assign', icon: Users, onClick: () => setShowBulk(true), variant: 'secondary' },
          ]}
        />
      </div>

      {/* Desktop Summary cards */}
      <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          { label: 'Total Invoiced', value: `₦${totalDue.toLocaleString()}`, icon: Receipt, color: 'text-primary bg-primary/10' },
          { label: 'Total Collected', value: `₦${totalPaid.toLocaleString()}`, icon: CheckCircle2, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/15' },
          { label: 'Outstanding', value: `₦${totalOutstanding.toLocaleString()}`, icon: AlertCircle, color: 'text-red-600 bg-red-50 dark:bg-red-500/15' },
          { label: 'Unpaid / Partial', value: unpaidCount, icon: Clock, color: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15' },
        ].map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="rounded-2xl">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center ${color}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted-foreground truncate">{label}</p>
                <p className="text-lg font-bold text-foreground truncate tabular-nums">{value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <AppSegmentedTabs
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { value: 'invoices', label: 'All Invoices', count: totalInvoices || allInvoicesTotal },
          { value: 'outstanding', label: 'Outstanding', count: feeSummary?.outstandingStudentsCount ?? outstandingByStudent.length },
        ]}
      />

      {activeTab === 'invoices' ? (
        <div className="space-y-4">
          {/* Mobile Search + Filter Drawer Trigger */}
          <div className="md:hidden">
            <AppSearchFilterBar
              value={search}
              onChange={setSearch}
              placeholder="Search student, admission no., invoice..."
              onFilterClick={() => setFilterDrawerOpen(true)}
              activeFilterCount={activeFilterCount}
              filterLabel="Filter invoices"
            />
          </div>

          {/* Desktop Filters */}
          <div className="hidden md:flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-48">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input placeholder="Search by name, admission no., invoice..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Select value={filterClass} onValueChange={setFilterClass}>
              <SelectTrigger className="w-36"><SelectValue placeholder="Class" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Classes</SelectItem>
                {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filterTerm} onValueChange={setFilterTerm}>
              <SelectTrigger className="w-40"><SelectValue placeholder="Term" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Terms</SelectItem>
                <SelectItem value="First Term">First Term</SelectItem>
                <SelectItem value="Second Term">Second Term</SelectItem>
                <SelectItem value="Third Term">Third Term</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-36"><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="unpaid">Unpaid</SelectItem>
                <SelectItem value="partial">Partial</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {isLoading ? (
            <div className="p-12 text-center bg-card rounded-2xl border border-border">
              <Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center bg-card rounded-2xl border border-border text-muted-foreground text-sm">
              No payment records found.
            </div>
          ) : (
            <>
              {/* Mobile Invoice Cards */}
              <div className="md:hidden space-y-2.5">
                {filtered.map(p => {
                  const student = studentMap[p.student_id];
                  const cls = classMap[student?.class_id];
                  const balance = (p.amount_due || 0) - (p.amount_paid || 0);
                  const statusColor = p.status === 'paid'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : p.status === 'partial'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-red-600 dark:text-red-400';
                  const statusLabel = (STATUS_CONFIG[p.status] || STATUS_CONFIG.unpaid).label;
                  return (
                    <div key={p.id} className="bg-card rounded-2xl border border-border p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-foreground truncate">{student?.full_name || '—'}</p>
                          <p className="text-xs text-muted-foreground truncate">
                            {[student?.admission_number, formatClassName(cls)].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-bold text-foreground tabular-nums">
                            ₦{(p.amount_due || 0).toLocaleString()}
                          </p>
                          <p className={`text-xs font-semibold ${statusColor}`}>{statusLabel}</p>
                        </div>
                      </div>

                      <div className="text-xs text-muted-foreground space-y-0.5">
                        <p className="text-foreground/90 font-medium truncate">{p.description}</p>
                        <p className="truncate">
                          {[p.term, p.session, p.invoice_number].filter(Boolean).join(' · ')}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                        <div className="text-xs tabular-nums">
                          <span className="text-emerald-600 font-medium">Paid ₦{(p.amount_paid || 0).toLocaleString()}</span>
                          {balance > 0 && (
                            <span className="text-red-600 font-semibold ml-2">Bal ₦{balance.toLocaleString()}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {p.status !== 'paid' && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-9 rounded-full px-3 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                              onClick={() => openPayDialog(p)}
                            >
                              <CreditCard className="w-3.5 h-3.5 mr-1" />Pay
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 rounded-full"
                            aria-label={`Edit invoice ${p.invoice_number || ''}`}
                            onClick={() => openEdit(p)}
                          >
                            <Pencil className="w-4 h-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 rounded-full text-destructive hover:text-destructive"
                            aria-label={`Delete invoice ${p.invoice_number || ''}`}
                            onClick={() => setDeleteTargetId(p.id)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <Card className="hidden md:block rounded-2xl overflow-hidden">
                <CardContent className="p-0">
                  <Table className="border-0">
                    <TableHeader>
                      <TableRow className="border-b border-border bg-muted/40">
                        <TableHead className="text-left p-3 font-medium text-muted-foreground">Student</TableHead>
                        <TableHead className="text-left p-3 font-medium text-muted-foreground">Description</TableHead>
                        <TableHead className="text-left p-3 font-medium text-muted-foreground">Term</TableHead>
                        <TableHead className="text-right p-3 font-medium text-muted-foreground">Amount Due</TableHead>
                        <TableHead className="text-right p-3 font-medium text-muted-foreground">Paid</TableHead>
                        <TableHead className="text-right p-3 font-medium text-muted-foreground">Balance</TableHead>
                        <TableHead className="text-center p-3 font-medium text-muted-foreground">Status</TableHead>
                        <TableHead className="text-center p-3 font-medium text-muted-foreground">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filtered.map(p => {
                        const student = studentMap[p.student_id];
                        const cls = classMap[student?.class_id];
                        const balance = (p.amount_due || 0) - (p.amount_paid || 0);
                        const cfg = STATUS_CONFIG[p.status] || STATUS_CONFIG.unpaid;
                        return (
                          <TableRow key={p.id} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                            <TableCell className="p-3">
                              <p className="font-medium text-foreground">{student?.full_name || '—'}</p>
                              <p className="text-xs text-muted-foreground">{student?.admission_number} · {formatClassName(cls)}</p>
                            </TableCell>
                            <TableCell className="p-3">
                              <p className="text-foreground">{p.description}</p>
                              <p className="text-xs text-muted-foreground">{p.invoice_number}</p>
                            </TableCell>
                            <TableCell className="p-3 text-muted-foreground">{p.term}<br /><span className="text-xs">{p.session}</span></TableCell>
                            <TableCell className="p-3 text-right font-medium tabular-nums">₦{(p.amount_due || 0).toLocaleString()}</TableCell>
                            <TableCell className="p-3 text-right text-emerald-600 font-medium tabular-nums">₦{(p.amount_paid || 0).toLocaleString()}</TableCell>
                            <TableCell className="p-3 text-right text-red-600 font-medium tabular-nums">₦{balance.toLocaleString()}</TableCell>
                            <TableCell className="p-3 text-center">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${cfg.className}`}>{cfg.label}</span>
                            </TableCell>
                            <TableCell className="p-3 text-center">
                              <div className="flex items-center justify-center gap-1">
                                {p.status !== 'paid' && (
                                  <Button size="sm" variant="outline" className="h-7 text-xs px-2 text-emerald-700 border-emerald-200 hover:bg-emerald-50" onClick={() => openPayDialog(p)}>
                                    <CreditCard className="w-3 h-3 mr-1" />Pay
                                  </Button>
                                )}
                                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Edit invoice ${p.invoice_number || ''}`} onClick={() => openEdit(p)}>
                                  <Pencil className="w-3.5 h-3.5" />
                                </Button>
                                <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" aria-label={`Delete invoice ${p.invoice_number || ''}`} onClick={() => setDeleteTargetId(p.id)}>
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
              <Paginator total={totalInvoices} page={page} perPage={PER_PAGE} onPage={setPage} />
            </>
          )}
        </div>
      ) : (
        <div>
          {outstandingByStudent.length === 0 ? (
            <div className="p-12 text-center bg-card rounded-2xl border border-border">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
              <p className="font-medium text-foreground">All fees are settled!</p>
              <p className="text-sm text-muted-foreground">No students have outstanding balances.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {feeSummary?.outstandingStudentsCount ?? outstandingByStudent.length} student(s) have outstanding balances
                {(feeSummary?.outstandingStudentsCount ?? 0) > outstandingByStudent.length ? ' (showing top 100 by balance)' : ''}
              </p>
              {outstandingByStudent.map(({ studentId, invoices: sPayments = [], totalBalance }) => {
                const student = studentMap[studentId];
                const cls = classMap[student?.class_id];
                const isOpen = expandedStudent === studentId;
                return (
                  <Card key={studentId} className="rounded-2xl overflow-hidden">
                    <CardContent className="p-0">
                      <button
                        type="button"
                        className="w-full flex items-center gap-4 p-4 hover:bg-muted/30 transition-colors text-left"
                        onClick={() => setExpandedStudent(isOpen ? null : studentId)}
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm text-foreground truncate">{student?.full_name || '—'}</p>
                          <p className="text-xs text-muted-foreground truncate">{[student?.admission_number, formatClassName(cls)].filter(Boolean).join(' · ')}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-bold text-red-600 tabular-nums">₦{totalBalance.toLocaleString()}</p>
                          <p className="text-xs text-muted-foreground">{sPayments.length} invoice{sPayments.length !== 1 ? 's' : ''}</p>
                        </div>
                        {isOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
                      </button>

                      {isOpen && (
                        <div className="border-t border-border divide-y divide-border">
                          {sPayments.map(p => {
                            const balance = (p.amount_due || 0) - (p.amount_paid || 0);
                            const statusTextColor = p.status === 'partial' ? 'text-amber-600' : 'text-red-600';
                            const cfg = STATUS_CONFIG[p.status] || STATUS_CONFIG.unpaid;
                            return (
                              <div key={p.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium truncate">{p.description}</p>
                                  <p className="text-xs text-muted-foreground truncate">
                                    {[p.term, p.session, `Due ₦${(p.amount_due || 0).toLocaleString()}`, `Paid ₦${(p.amount_paid || 0).toLocaleString()}`].filter(Boolean).join(' · ')}
                                  </p>
                                </div>
                                <div className="text-right shrink-0">
                                  <p className="text-xs font-bold text-red-600 tabular-nums">₦{balance.toLocaleString()}</p>
                                  <p className={`text-[11px] font-semibold ${statusTextColor}`}>{cfg.label}</p>
                                </div>
                                <Button size="sm" variant="outline" className="h-8 rounded-full text-xs px-3 text-emerald-700 border-emerald-200 hover:bg-emerald-50 shrink-0" onClick={() => openPayDialog(p)}>
                                  <CreditCard className="w-3 h-3 mr-1" />Pay
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Mobile Filter Drawer */}
      <Drawer open={filterDrawerOpen} onOpenChange={setFilterDrawerOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Filter Invoices</DrawerTitle>
          </DrawerHeader>
          <div className="px-4 space-y-4 pb-2">
            <div className="space-y-1.5">
              <Label>Class</Label>
              <Select value={filterClass} onValueChange={setFilterClass}>
                <SelectTrigger className="min-h-[44px]"><SelectValue placeholder="Class" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Classes</SelectItem>
                  {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Term</Label>
              <Select value={filterTerm} onValueChange={setFilterTerm}>
                <SelectTrigger className="min-h-[44px]"><SelectValue placeholder="Term" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Terms</SelectItem>
                  <SelectItem value="First Term">First Term</SelectItem>
                  <SelectItem value="Second Term">Second Term</SelectItem>
                  <SelectItem value="Third Term">Third Term</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="min-h-[44px]"><SelectValue placeholder="Status" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="unpaid">Unpaid</SelectItem>
                  <SelectItem value="partial">Partial</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DrawerFooter className="flex-row gap-2.5">
            <Button
              variant="outline"
              className="flex-1 rounded-full min-h-[44px]"
              onClick={() => {
                setFilterClass('all');
                setFilterTerm('all');
                setFilterStatus('all');
              }}
            >
              Reset
            </Button>
            <Button className="flex-1 rounded-full min-h-[44px]" onClick={() => setFilterDrawerOpen(false)}>
              Apply
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {/* ─── Create / Edit Invoice Dialog ─── */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-primary" />
              {editingId ? 'Edit Payment Record' : 'New Invoice'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
          <div className="space-y-2">
            <Label>Class *</Label>
            <Select value={form.class_id} onValueChange={v => setForm(f => ({ ...f, class_id: v, student_id: '' }))}>
              <SelectTrigger className={formErrors.class_id ? 'border-destructive' : ''}><SelectValue placeholder="Select class first" /></SelectTrigger>
              <SelectContent>
                {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
              </SelectContent>
            </Select>
            <FieldError msg={formErrors.class_id} />
          </div>
          <div className="space-y-2">
            <Label>Student *</Label>
            <Select
              value={form.student_id}
              onValueChange={v => setForm(f => ({ ...f, student_id: v }))}
              disabled={!form.class_id}
            >
              <SelectTrigger className={formErrors.student_id ? 'border-destructive' : ''}>
                <SelectValue placeholder={!form.class_id ? 'Select a class first' : formClassStudents.length === 0 ? 'No students in this class' : 'Select student'} />
              </SelectTrigger>
              <SelectContent>
                {formClassStudents.map(s => <SelectItem key={s.id} value={s.id}>{s.full_name} ({s.admission_number})</SelectItem>)}
              </SelectContent>
            </Select>
            <FieldError msg={formErrors.student_id} />
          </div>
          <div className="space-y-2">
            <Label>Description *</Label>
            <Input placeholder="e.g. School Fees First Term 2024/2025" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} className={formErrors.description ? 'border-destructive' : ''} />
            <FieldError msg={formErrors.description} />
          </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Session *</Label>
                <SessionSelect value={form.session} onValueChange={v => setForm(f => ({ ...f, session: v }))} />
              </div>
              <div className="space-y-2">
                <Label>Term *</Label>
                <Select value={form.term} onValueChange={v => setForm(f => ({ ...f, term: v }))}>
                  <SelectTrigger><SelectValue placeholder="Select term" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="First Term">First Term</SelectItem>
                    <SelectItem value="Second Term">Second Term</SelectItem>
                    <SelectItem value="Third Term">Third Term</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Amount Due (₦) *</Label>
                <Input type="number" placeholder="0" value={form.amount_due} onChange={e => setForm(f => ({ ...f, amount_due: e.target.value }))} className={formErrors.amount_due ? 'border-destructive' : ''} />
                <FieldError msg={formErrors.amount_due} />
              </div>
              <div className="space-y-2">
                <Label>Amount Paid (₦)</Label>
                <Input type="number" placeholder="0" value={form.amount_paid} onChange={e => setForm(f => ({ ...f, amount_paid: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Due Date</Label>
                <Input type="date" value={form.due_date} onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Payment Date</Label>
                <Input type="date" value={form.payment_date} onChange={e => setForm(f => ({ ...f, payment_date: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Payment Method</Label>
              <Select value={form.payment_method} onValueChange={v => setForm(f => ({ ...f, payment_method: v }))}>
                <SelectTrigger><SelectValue placeholder="Select method" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                  <SelectItem value="online">Online</SelectItem>
                  <SelectItem value="cheque">Cheque</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Input placeholder="Any additional notes..." value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
            <div className="flex gap-3 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => setShowDialog(false)}>Cancel</Button>
              <Button className="flex-1" onClick={handleSave} disabled={saving}>
                {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
                {editingId ? 'Update' : 'Create Invoice'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── Quick Record Payment Dialog ─── */}
      <Dialog open={!!payDialog} onOpenChange={() => setPayDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-emerald-600" /> Record Payment
            </DialogTitle>
          </DialogHeader>
          {payDialog && (
            <div className="space-y-4">
              <div className="bg-muted/40 rounded-lg p-3 text-sm space-y-1">
                <p className="font-medium">{studentMap[payDialog.student_id]?.full_name}</p>
                <p className="text-muted-foreground">{payDialog.description}</p>
                <div className="flex justify-between pt-1">
                  <span className="text-muted-foreground">Remaining balance:</span>
                  <span className="font-bold text-red-600">₦{((payDialog.amount_due || 0) - (payDialog.amount_paid || 0)).toLocaleString()}</span>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Amount Received (₦) *</Label>
                <Input type="number" placeholder="0" value={payAmount} onChange={e => setPayAmount(e.target.value)} autoFocus />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label>Payment Method</Label>
                  <Select value={payMethod} onValueChange={setPayMethod}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">Cash</SelectItem>
                      <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                      <SelectItem value="online">Online</SelectItem>
                      <SelectItem value="cheque">Cheque</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Date</Label>
                  <Input type="date" value={payDate} onChange={e => setPayDate(e.target.value)} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Notes (optional)</Label>
                <Input placeholder="Receipt number, etc." value={payNotes} onChange={e => setPayNotes(e.target.value)} />
              </div>
              <div className="flex gap-3">
                <Button variant="outline" className="flex-1" onClick={() => setPayDialog(null)}>Cancel</Button>
                <Button className="flex-1 bg-emerald-600 hover:bg-emerald-700" onClick={handleRecordPayment} disabled={paying}>
                  {paying ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
                  Record
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ─── Bulk Assign Fees Dialog ─── */}
      <Dialog open={showBulk} onOpenChange={(open) => { setShowBulk(open); if (!open) setBulkErrors({}); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="w-5 h-5 text-primary" /> Bulk Assign Fees
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2 text-sm">
            <p className="text-muted-foreground">Creates an invoice for every student in the selected class.</p>
            <div className="space-y-2">
              <Label>Class *</Label>
              <Select value={bulkForm.class_id} onValueChange={v => setBulkForm(f => ({ ...f, class_id: v }))}>
                <SelectTrigger className={bulkErrors.class_id ? 'border-destructive' : ''}><SelectValue placeholder="Select class" /></SelectTrigger>
                <SelectContent>
                  {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
                </SelectContent>
              </Select>
              <FieldError msg={bulkErrors.class_id} />
            </div>
            <div className="space-y-2">
              <Label>Description *</Label>
              <Input placeholder="e.g. School Fees First Term 2025/2026" value={bulkForm.description} onChange={e => setBulkForm(f => ({ ...f, description: e.target.value }))} className={bulkErrors.description ? 'border-destructive' : ''} />
              <FieldError msg={bulkErrors.description} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Session *</Label>
                <SessionSelect value={bulkForm.session} onValueChange={v => setBulkForm(f => ({ ...f, session: v }))} />
              </div>
              <div className="space-y-2">
                <Label>Term *</Label>
                <Select value={bulkForm.term} onValueChange={v => setBulkForm(f => ({ ...f, term: v }))}>
                  <SelectTrigger><SelectValue placeholder="Term" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="First Term">First Term</SelectItem>
                    <SelectItem value="Second Term">Second Term</SelectItem>
                    <SelectItem value="Third Term">Third Term</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Amount Due (₦) *</Label>
                <Input type="number" placeholder="0" value={bulkForm.amount_due} onChange={e => setBulkForm(f => ({ ...f, amount_due: e.target.value }))} className={bulkErrors.amount_due ? 'border-destructive' : ''} />
                <FieldError msg={bulkErrors.amount_due} />
              </div>
              <div className="space-y-2">
                <Label>Due Date</Label>
                <Input type="date" value={bulkForm.due_date} onChange={e => setBulkForm(f => ({ ...f, due_date: e.target.value }))} />
              </div>
            </div>
            {bulkForm.class_id && bulkClassStudents.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Select Students</Label>
                  <button className="text-xs text-primary underline" onClick={toggleBulkAll}>
                    {bulkSelected.size === bulkClassStudents.length ? 'Deselect All' : 'Select All'}
                  </button>
                </div>
                <div className="border border-border rounded-lg max-h-40 overflow-y-auto divide-y divide-border">
                  {bulkClassStudents.map(s => (
                    <label key={s.id} className="flex items-center gap-2 px-3 py-2 hover:bg-muted/30 cursor-pointer text-sm">
                      <input
                        type="checkbox"
                        checked={bulkSelected.has(s.id)}
                        onChange={() => setBulkSelected(prev => { const n = new Set(prev); n.has(s.id) ? n.delete(s.id) : n.add(s.id); return n; })}
                        className="w-3.5 h-3.5"
                      />
                      <span>{s.full_name}</span>
                      <span className="text-xs text-muted-foreground ml-auto">{s.admission_number}</span>
                    </label>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {bulkSelected.size > 0 ? `${bulkSelected.size} selected` : `All ${bulkClassStudents.length} students will be invoiced`}
                </p>
              </div>
            )}
            <div className="flex gap-3 pt-1">
              <Button variant="outline" className="flex-1" onClick={() => setShowBulk(false)}>Cancel</Button>
              <Button className="flex-1" onClick={handleBulkAssign} disabled={bulkSaving}>
                {bulkSaving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Plus className="w-4 h-4 mr-2" />}
                {bulkSaving ? 'Creating...' : 'Create Invoices'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTargetId} onOpenChange={(open) => !open && setDeleteTargetId(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete payment record?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove this invoice record. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}