import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { filterAll } from '@/lib/entityPagination';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Wallet, Plus, Edit, ArrowLeft, X, Loader2, CheckCircle2, AlertCircle, Phone, Building2, CreditCard, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { getCurrentMonthKey } from '@/lib/performanceRewards';
import PageHeader from '@/components/shared/PageHeader';
import { NIGERIAN_BANKS } from '@/lib/nigerianBanks';

export default function StaffBankDetails() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const currentMonth = getCurrentMonthKey();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ bank_name: '', account_number: '', account_name: '', phone_number: '' });


  const { data: bankDetails = [] } = useQuery({
    queryKey: ['myBankDetails', currentUser?.id],
    queryFn: () => base44.entities.TeacherBankDetail.filter({ staff_user_id: currentUser.id }),
    enabled: !!currentUser?.id,
  });
  const { data: bonusRequests = [] } = useQuery({
    queryKey: ['myBonusRequests', currentUser?.id],
    queryFn: () => filterAll(base44.entities.BonusRequest, { staff_user_id: currentUser.id }),
    enabled: !!currentUser?.id,
  });

  const bank = bankDetails[0];
  const currentRequest = bonusRequests.find(r => r.month_key === currentMonth);
  const hasPendingRequest = currentRequest && (currentRequest.status === 'pending' || currentRequest.status === 'approved');
  const canEdit = !hasPendingRequest;

  useEffect(() => {
    if (bank && !showForm) {
      setForm({
        bank_name: bank.bank_name || '',
        account_number: bank.account_number || '',
        account_name: bank.account_name || '',
        phone_number: bank.phone_number || '',
      });
    }
  }, [bank, showForm]);

  const openForm = () => {
    setForm({
      bank_name: bank?.bank_name || '',
      account_number: bank?.account_number || '',
      account_name: bank?.account_name || '',
      phone_number: bank?.phone_number || '',
    });
    setShowForm(true);
  };

  const saveBankMutation = useMutation({
    mutationFn: async () => {
      if (!currentUser?.id) throw new Error('Not signed in');
      const payload = {
        bank_name: form.bank_name.trim(),
        account_number: form.account_number.trim(),
        account_name: form.account_name.trim(),
        phone_number: form.phone_number.trim(),
      };
      if (bank) {
        await base44.entities.TeacherBankDetail.update(bank.id, payload);
      } else {
        await base44.entities.TeacherBankDetail.create({
          staff_user_id: currentUser.id,
          staff_name: currentUser.full_name,
          ...payload,
        });
      }
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['myBankDetails', currentUser?.id] });
      const snapshot = queryClient.getQueryData(['myBankDetails', currentUser?.id]);
      const optimisticBank = bank
        ? { ...bank, ...form }
        : {
            id: 'optimistic',
            staff_user_id: currentUser?.id,
            staff_name: currentUser?.full_name,
            ...form,
          };
      queryClient.setQueryData(['myBankDetails', currentUser?.id], [optimisticBank]);
      return { snapshot };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshot) queryClient.setQueryData(['myBankDetails', currentUser?.id], ctx.snapshot);
      toast.error('Failed to save bank details');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myBankDetails'] });
      setShowForm(false);
      toast.success('Bank Details Saved Successfully');
    },
  });

  const handleSave = () => {
    if (!form.bank_name || !form.account_number.trim() || !form.account_name.trim()) {
      toast.error('Please fill in Bank Name, Account Number, and Account Name');
      return;
    }
    if (!/^\d{10}$/.test(form.account_number.trim())) {
      toast.error('Account Number must be exactly 10 digits');
      return;
    }
    saveBankMutation.mutate();
  };

  return (
    <div className="space-y-5">
      <div>
        <Link to="/staff/performance" className="hidden md:inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-2">
          <ArrowLeft className="w-4 h-4" /> Back to Rewards
        </Link>
        <PageHeader title="Bank Details" subtitle="Manage your bank account for bonus payments" />
      </div>

      {/* Verification Status */}
      <div className={`rounded-2xl border p-4 sm:p-5 flex items-center gap-3.5 ${bank ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20' : 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/20'}`}>
        <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${bank ? 'bg-emerald-500/15 text-emerald-600' : 'bg-amber-500/15 text-amber-600'}`}>
          {bank ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
        </div>
        <div className="min-w-0">
          <p className="font-semibold text-sm text-foreground">{bank ? 'Bank Details Verified' : 'Bank Details Not Added'}</p>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            {bank ? 'Your bank details are on file and ready for bonus payments.' : 'Add your bank details to receive bonus payments.'}
          </p>
        </div>
      </div>

      {/* Bank Details Display / Edit */}
      <div className="bg-card rounded-2xl border border-border p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-semibold text-foreground text-sm sm:text-base flex items-center gap-2">
            <Wallet className="w-4 h-4 text-primary" />
            Your Bank Information
          </h3>
          {bank && canEdit && (
            <Button size="sm" variant="outline" className="rounded-full min-h-[38px]" onClick={openForm}>
              <Edit className="w-3.5 h-3.5 mr-1.5" />Edit
            </Button>
          )}
        </div>

        {bank ? (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            <DetailRow icon={Building2} label="Bank Name" value={bank.bank_name} />
            <DetailRow icon={CreditCard} label="Account Number" value={bank.account_number} mono />
            <DetailRow icon={User} label="Account Name" value={bank.account_name} />
            {bank.phone_number && <DetailRow icon={Phone} label="Phone Number" value={bank.phone_number} mono />}
          </div>
        ) : (
          <div className="text-center py-6 space-y-3">
            <AlertCircle className="w-9 h-9 text-muted-foreground mx-auto" />
            <p className="text-sm text-muted-foreground">No bank details on file yet.</p>
            <Button onClick={openForm} className="w-full sm:w-auto rounded-full min-h-[44px]">
              <Plus className="w-4 h-4 mr-1.5" />Add Bank Details
            </Button>
          </div>
        )}

        {!canEdit && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
            <p className="text-xs sm:text-sm text-amber-700 dark:text-amber-400">Bank details cannot be edited while a payment request is pending.</p>
          </div>
        )}
      </div>

      {/* Bank Form Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowForm(false)} />
          <div className="relative bg-card rounded-t-3xl sm:rounded-2xl border border-border shadow-2xl max-w-md w-full p-5 sm:p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-lg text-foreground">{bank ? 'Edit Bank Details' : 'Add Bank Details'}</h3>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Close" className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-muted">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label>Bank Name <span className="text-red-500">*</span></Label>
                <Select
                  value={form.bank_name || undefined}
                  onValueChange={(v) => setForm(p => ({ ...p, bank_name: v }))}
                >
                  <SelectTrigger className="w-full min-h-[44px]">
                    <SelectValue placeholder="Select your bank..." />
                  </SelectTrigger>
                  <SelectContent>
                    {NIGERIAN_BANKS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Account Number <span className="text-red-500">*</span></Label>
                <Input className="min-h-[44px] tabular-nums" value={form.account_number} onChange={e => setForm(p => ({ ...p, account_number: e.target.value.replace(/\D/g, '') }))} placeholder="0123456789" maxLength={10} />
              </div>
              <div className="space-y-1.5">
                <Label>Account Name <span className="text-red-500">*</span></Label>
                <Input className="min-h-[44px]" value={form.account_name} onChange={e => setForm(p => ({ ...p, account_name: e.target.value }))} placeholder="John Doe" />
              </div>
              <div className="space-y-1.5">
                <Label>Phone Number (optional)</Label>
                <Input className="min-h-[44px] tabular-nums" value={form.phone_number} onChange={e => setForm(p => ({ ...p, phone_number: e.target.value }))} placeholder="08012345678" />
              </div>
            </div>
            <div className="flex gap-2.5 mt-6">
              <Button variant="outline" className="flex-1 rounded-full min-h-[44px]" onClick={() => setShowForm(false)}>Cancel</Button>
              <Button className="flex-1 rounded-full min-h-[44px]" onClick={handleSave} disabled={saveBankMutation.isPending}>
                {saveBankMutation.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
                Save Bank Details
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DetailRow({ icon: Icon, label, value, mono = false }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-3 bg-card">
      <div className="flex items-center gap-2.5 text-muted-foreground min-w-0">
        <Icon className="w-4 h-4 shrink-0" />
        <span className="text-xs font-medium">{label}</span>
      </div>
      <span className={`text-sm font-semibold text-foreground text-right truncate ${mono ? 'font-mono tabular-nums' : ''}`}>
        {value}
      </span>
    </div>
  );
}