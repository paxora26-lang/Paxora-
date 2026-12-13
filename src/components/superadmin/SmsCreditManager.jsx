import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertCircle } from 'lucide-react';
import { allocateSmsCredit, getSmsBalance, getSmsCost } from '@/lib/smsCreditClient';

// Allocate-SMS-credit dialog.  Superadmin enters a Naira amount; the
// school's balance is topped up and an 'allocation' ledger entry is
// recorded.  `school` is the School row to allocate to.
export default function SmsCreditManager({ open, onOpenChange, school, onAllocated }) {
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(null);
  const [cost, setCost] = useState(6);

  useEffect(() => {
    if (open && school?.id) {
      setError('');
      setAmount('');
      getSmsBalance(school.id).then(setCurrent).catch(() => setCurrent(null));
      getSmsCost().then(setCost).catch(() => {});
    }
  }, [open, school?.id]);

  const handleAllocate = async () => {
    const amt = Number(amount);
    if (!amt || amt <= 0) { setError('Enter a positive amount'); return; }
    setLoading(true);
    setError('');
    try {
      const session = JSON.parse(localStorage.getItem('platform_admin_session') || '{}');
      const result = await allocateSmsCredit({
        school_id: school.id,
        school_identifier: school.school_identifier,
        school_name: school.school_name,
        amount: amt,
        allocated_by: session?.full_name || 'Superadmin',
      });
      onAllocated?.(result);
      onOpenChange(false);
    } catch (e) {
      setError(e.message || 'Allocation failed');
    } finally {
      setLoading(false);
    }
  };

  const estSms = Math.floor(Number(amount || 0) / cost);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Allocate SMS Credit — {school?.school_name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2.5">
            <span className="text-sm text-muted-foreground">Current balance</span>
            <span className="text-sm font-semibold tabular-nums">₦{(current?.balance || 0).toLocaleString()}</span>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sms-amount">Amount to allocate (₦)</Label>
            <Input
              id="sms-amount"
              type="number"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 6000"
            />
            <p className="text-xs text-muted-foreground">
              ₦{cost} per SMS · ₦{Number(amount || 0).toLocaleString()} ≈ {estSms.toLocaleString()} SMS
            </p>
          </div>
          {error && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>Cancel</Button>
          <Button onClick={handleAllocate} disabled={loading}>
            {loading ? 'Allocating…' : 'Allocate Credit'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}