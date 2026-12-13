import React, { useState, useEffect } from 'react';
import { CreditCard } from 'lucide-react';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';

/**
 * One-shot subscription renewal for a school.
 * Sets a new plan + expiry date, activates the school, and clears the
 * auto-deactivated lock so all portal logins are restored. No data is lost.
 */
export default function RenewPlanDialog({ open, school, admin, loading, onConfirm, onCancel }) {
  const [plan, setPlan] = useState('plan_b');
  const [expiryDate, setExpiryDate] = useState('');

  useEffect(() => {
    if (!open) return;
    setPlan(school?.plan && school.plan !== 'none' ? school.plan : 'plan_b');
    const d = new Date();
    d.setDate(d.getDate() + 365);
    setExpiryDate(d.toISOString().split('T')[0]);
  }, [open, school]);

  if (!open) return null;

  const todayStr = new Date().toISOString().split('T')[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-card rounded-2xl border border-border shadow-xl max-w-md w-full p-6 space-y-4">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 flex items-center justify-center">
            <CreditCard className="w-4 h-4 text-emerald-600" />
          </div>
          <div>
            <h3 className="font-semibold text-foreground">Renew / Activate Plan</h3>
            <p className="text-xs text-muted-foreground">{school?.school_name}</p>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          This sets a new subscription plan and expiry date, activates the school, and unblocks all portal logins. No data is lost.
        </p>
        <div>
          <label className="block text-sm font-medium text-foreground mb-1.5">Plan</label>
          <Select value={plan} onValueChange={setPlan}>
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="plan_a">Plan A</SelectItem>
              <SelectItem value="plan_b">Plan B</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="block text-sm font-medium text-foreground mb-1.5">New Expiry Date</label>
          <input
            type="date"
            min={todayStr}
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
            className="form-input"
          />
        </div>
        {admin && (
          <p className="text-xs text-muted-foreground">Admin: {admin.full_name} ({admin.login_id})</p>
        )}
        <div className="flex justify-end gap-3 pt-1">
          <button
            onClick={onCancel}
            className="px-4 py-2.5 rounded-xl text-sm font-medium border border-border text-muted-foreground hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm({ plan, expiryDate })}
            disabled={loading || !expiryDate}
            className="px-4 py-2.5 rounded-xl text-sm font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors disabled:opacity-50"
          >
            {loading ? 'Saving...' : 'Renew & Activate'}
          </button>
        </div>
      </div>
    </div>
  );
}