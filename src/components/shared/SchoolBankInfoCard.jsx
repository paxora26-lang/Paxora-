import React from 'react';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Building2, CreditCard, User, Wallet } from 'lucide-react';

/**
 * SchoolBankInfoCard — read-only display of the school's fee-payment bank
 * account, shown on the parent and student portals. Renders nothing unless
 * the admin has enabled "show_bank_details" and filled in the account.
 */
export default function SchoolBankInfoCard() {
  const { currentUser } = useSchoolAuth();
  const { settings } = useSchoolSettings(currentUser);

  if (!settings?.show_bank_details) return null;
  if (!settings.bank_name && !settings.account_number && !settings.account_name) return null;

  return (
    <div className="card">
      <h2 className="font-semibold text-foreground mb-1 flex items-center gap-2">
        <Wallet className="w-4 h-4 text-primary" /> School Payment Account
      </h2>
      <p className="text-xs text-muted-foreground mb-4">Make fee payments to the school account below.</p>
      <div className="space-y-3">
        {settings.bank_name && <Row icon={Building2} label="Bank" value={settings.bank_name} />}
        {settings.account_name && <Row icon={User} label="Account Name" value={settings.account_name} />}
        {settings.account_number && <Row icon={CreditCard} label="Account Number" value={settings.account_number} />}
      </div>
    </div>
  );
}

function Row({ icon: Icon, label, value }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-xl bg-muted/40 border border-border">
      <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
        <Icon className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-sm font-semibold text-foreground truncate">{value}</p>
      </div>
    </div>
  );
}