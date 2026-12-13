import React, { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Building2, Loader2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { NIGERIAN_BANKS } from '@/lib/nigerianBanks';

/**
 * SchoolBankAccountCard — admin form to enter the school's fee-payment bank
 * account. Saved to SchoolSettings and shown on the parent/student portals
 * when "show_bank_details" is on. Self-contained: loads + saves its own
 * slice of SchoolSettings so it can be dropped into AdminSettings.
 */
export default function SchoolBankAccountCard() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const { settings, settingsId } = useSchoolSettings(currentUser);
  const [form, setForm] = useState({ bank_name: '', account_name: '', account_number: '', show_bank_details: false });
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Depend on a stable string signature of the bank fields — NOT the settings
  // object reference (which can be a new object every render when no settings
  // record exists yet, which would reset the form and wipe the selection).
  const bankSig = settings
    ? `${settings.bank_name || ''}|${settings.account_name || ''}|${settings.account_number || ''}|${settings.show_bank_details ?? false}`
    : '';
  useEffect(() => {
    if (!dirty) {
      setForm({
        bank_name: settings?.bank_name || '',
        account_name: settings?.account_name || '',
        account_number: settings?.account_number || '',
        show_bank_details: settings?.show_bank_details ?? false,
      });
    }
     
  }, [bankSig, dirty]);

  const set = (k, v) => { setForm(p => ({ ...p, [k]: v })); setDirty(true); };

  const handleSave = async () => {
    const cleanNum = (form.account_number || '').trim();
    const cleanName = (form.account_name || '').trim();
    if (form.show_bank_details && (!form.bank_name || !cleanName || !cleanNum)) {
      toast.error('Fill in bank name, account name, and account number before showing on portals.');
      return;
    }
    if (cleanNum && !/^\d{10}$/.test(cleanNum)) {
      toast.error('Account number must be exactly 10 digits.');
      return;
    }
    setSaving(true);
    try {
      const data = {
        bank_name: form.bank_name || '',
        account_name: cleanName,
        account_number: cleanNum,
        show_bank_details: form.show_bank_details,
      };
      if (settingsId) {
        await base44.entities.SchoolSettings.update(settingsId, data);
      } else {
        await base44.entities.SchoolSettings.create(data);
      }
      await queryClient.invalidateQueries({ queryKey: ['school-settings'] });
      setDirty(false);
      toast.success('Bank details saved');
    } catch (err) {
      toast.error(err?.message || 'Failed to save bank details');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Wallet className="w-4 h-4" /> School Bank Account
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          These account details are shown to parents and students on their portals so they can make fee payments to the school. Toggle the switch below to display them.
        </p>
        <div className="space-y-2">
          <Label>Bank Name</Label>
          <Select
            value={form.bank_name}
            onValueChange={(v) => set('bank_name', v)}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select bank..." />
            </SelectTrigger>
            <SelectContent>
              {NIGERIAN_BANKS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Account Name</Label>
            <Input value={form.account_name} onChange={e => set('account_name', e.target.value)} placeholder="School / Account Name" />
          </div>
          <div className="space-y-2">
            <Label>Account Number</Label>
            <Input value={form.account_number} onChange={e => set('account_number', e.target.value.replace(/\D/g, ''))} placeholder="0123456789" maxLength={10} />
          </div>
        </div>
        <div className="flex items-center justify-between p-3 bg-muted/40 rounded-xl">
          <div>
            <p className="font-medium text-foreground text-sm">Show on Parent &amp; Student Portals</p>
            <p className="text-xs text-muted-foreground mt-0.5">When on, parents and students see these details for fee payments.</p>
          </div>
          <Switch checked={form.show_bank_details} onCheckedChange={v => set('show_bank_details', v)} />
        </div>
        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Building2 className="w-4 h-4 mr-2" />}
            Save Bank Details
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}