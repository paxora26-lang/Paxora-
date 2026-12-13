import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getSmsTransactions } from '@/lib/smsCreditClient';
import { Loader2 } from 'lucide-react';

// Modal showing a school's SMS transaction ledger (allocations + usage).
export default function SmsTransactionHistory({ open, onOpenChange, school }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open && school?.id) {
      setLoading(true);
      getSmsTransactions(school.id, 100)
        .then(setRows)
        .catch(() => setRows([]))
        .finally(() => setLoading(false));
    }
  }, [open, school?.id]);

  const fmtDate = (iso) => {
    try {
      const d = new Date(iso);
      return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
    } catch {
      return '';
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>SMS Transactions — {school?.school_name}</DialogTitle>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-auto">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin" />
              Loading…
            </div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">No transactions yet.</div>
          ) : (
            <table className="w-full text-xs min-w-[520px]">
              <thead className="text-muted-foreground text-left bg-muted/50 sticky top-0">
                <tr>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Date</th>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Type</th>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Recipient</th>
                  <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Amount</th>
                  <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((t) => {
                  const isAlloc = t.transaction_type === 'allocation';
                  return (
                    <tr key={t.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{fmtDate(t.created_date)}</td>
                      <td className="px-3 py-2.5">
                        <span className={isAlloc ? 'badge-success' : 'badge-info'}>
                          {isAlloc ? 'Allocation' : 'Usage'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 truncate max-w-[140px]" title={t.recipient || ''}>
                        {t.recipient || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {isAlloc ? '+' : '-'}₦{Number(t.amount || 0).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium whitespace-nowrap">
                        ₦{Number(t.new_balance || 0).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}