import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { CreditCard, AlertCircle, CheckCircle2, Clock } from 'lucide-react';

export default function FeeBalanceWidget({ studentId, compact = false }) {
  const { data: payments = [], isLoading } = useQuery({
    queryKey: ['payments', studentId],
    queryFn: () => base44.entities.Payment.filter({ student_id: studentId }),
    enabled: !!studentId,
  });

  if (!studentId || isLoading) return null;
  if (payments.length === 0) return null;

  const totalDue = payments.reduce((s, p) => s + (p.amount_due || 0), 0);
  const totalPaid = payments.reduce((s, p) => s + (p.amount_paid || 0), 0);
  const balance = totalDue - totalPaid;
  const hasUnpaid = payments.some(p => p.status === 'unpaid' || p.status === 'partial');

  if (compact) {
    return (
      <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm ${hasUnpaid ? 'bg-red-50 border-red-200' : 'bg-emerald-50 border-emerald-200'}`}>
        {hasUnpaid
          ? <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
          : <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
        <span className={hasUnpaid ? 'text-red-700 font-medium' : 'text-emerald-700 font-medium'}>
          {hasUnpaid ? `Outstanding: ₦${balance.toLocaleString()}` : 'Fees Cleared'}
        </span>
      </div>
    );
  }

  return (
    <div className={`rounded-xl border p-4 ${hasUnpaid ? 'bg-red-50 border-red-200' : 'bg-emerald-50 border-emerald-200'}`}>
      <div className="flex items-center gap-2 mb-3">
        <CreditCard className={`w-4 h-4 ${hasUnpaid ? 'text-red-600' : 'text-emerald-600'}`} />
        <h3 className={`font-semibold text-sm ${hasUnpaid ? 'text-red-800' : 'text-emerald-800'}`}>Fee Balance</h3>
      </div>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div>
          <p className="text-xs text-muted-foreground mb-0.5">Total Invoiced</p>
          <p className="font-bold text-foreground text-sm">₦{totalDue.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground mb-0.5">Amount Paid</p>
          <p className="font-bold text-emerald-600 text-sm">₦{totalPaid.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground mb-0.5">Balance</p>
          <p className={`font-bold text-sm ${balance > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
            ₦{balance.toLocaleString()}
          </p>
        </div>
      </div>
      {hasUnpaid && (
        <div className="mt-3 flex flex-wrap gap-2">
          {payments.filter(p => p.status !== 'paid').map(p => (
            <div key={p.id} className="flex items-center gap-1.5 text-xs bg-white border border-red-200 rounded-md px-2 py-1">
              <Clock className="w-3 h-3 text-amber-500" />
              <span className="text-foreground font-medium">{p.description}</span>
              <span className="text-red-600">₦{((p.amount_due || 0) - (p.amount_paid || 0)).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}