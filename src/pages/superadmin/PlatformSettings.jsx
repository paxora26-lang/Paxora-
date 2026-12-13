import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Save, Loader2, Megaphone, Wrench, Mail, Globe, Building2, Send } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/shared/PageHeader';

const TIMEZONES = [
  'Africa/Lagos', 'Africa/Accra', 'Africa/Nairobi', 'Africa/Johannesburg',
  'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Denver',
  'Europe/London', 'Europe/Paris', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Tokyo',
  'Australia/Sydney', 'UTC',
];

const CURRENCIES = [
  { code: 'NGN', symbol: '\u20a6', label: 'Nigerian Naira' },
  { code: 'USD', symbol: '$', label: 'US Dollar' },
  { code: 'GBP', symbol: '\u00a3', label: 'British Pound' },
  { code: 'EUR', symbol: '\u20ac', label: 'Euro' },
  { code: 'GHS', symbol: '\u20b5', label: 'Ghanaian Cedi' },
  { code: 'KES', symbol: 'KSh', label: 'Kenyan Shilling' },
  { code: 'ZAR', symbol: 'R', label: 'South African Rand' },
];

export default function PlatformSettings() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  const { data: settings, isLoading } = useQuery({
    queryKey: ['platform-settings'],
    queryFn: async () => {
      const all = await superAdmin.entities.PlatformSettings.list('-created_date', 10);
      return all?.[0] || null;
    },
    staleTime: 30000,
  });

  useEffect(() => {
    if (settings) {
      setForm({
        platform_name: settings.platform_name || 'School Management System',
        platform_logo: settings.platform_logo || '',
        support_email: settings.support_email || '',
        support_phone: settings.support_phone || '',
        default_timezone: settings.default_timezone || 'Africa/Lagos',
        default_currency: settings.default_currency || 'NGN',
        default_currency_symbol: settings.default_currency_symbol || '\u20a6',
        maintenance_mode: settings.maintenance_mode || false,
        announcement_text: settings.announcement_text || '',
        announcement_active: settings.announcement_active || false,
        announcement_type: settings.announcement_type || 'info',
        email_from_name: settings.email_from_name || '',
        sms_cost_per_message: settings.sms_cost_per_message ?? 6,
      });
    } else if (!isLoading && !form) {
      setForm({
        platform_name: 'School Management System',
        platform_logo: '',
        support_email: '',
        support_phone: '',
        default_timezone: 'Africa/Lagos',
        default_currency: 'NGN',
        default_currency_symbol: '\u20a6',
        maintenance_mode: false,
        announcement_text: '',
        announcement_active: false,
        announcement_type: 'info',
        email_from_name: '',
        sms_cost_per_message: 6,
      });
    }
  }, [settings, isLoading]);

  const handleSave = async () => {
    if (!form) return;
    setSaving(true);
    try {
      if (settings?.id) {
        await superAdmin.entities.PlatformSettings.update(settings.id, form);
      } else {
        await superAdmin.entities.PlatformSettings.create(form);
      }
      toast.success('Platform settings saved');
      queryClient.invalidateQueries({ queryKey: ['platform-settings'] });
    } catch (err) {
      toast.error(`Failed to save: ${err?.message || 'Unknown error'}`);
    }
    setSaving(false);
  };

  if (isLoading || !form) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader title="Platform Settings" subtitle="Configure platform-wide settings for all schools." />

      {/* General */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary" /> General
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Platform Name</Label>
              <Input
                value={form.platform_name}
                onChange={(e) => setForm({ ...form, platform_name: e.target.value })}
                placeholder="School Management System"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Platform Logo URL</Label>
              <Input
                value={form.platform_logo}
                onChange={(e) => setForm({ ...form, platform_logo: e.target.value })}
                placeholder="https://..."
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Support Contact */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Mail className="w-4 h-4 text-primary" /> Support Contact
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Support Email</Label>
              <Input
                type="email"
                value={form.support_email}
                onChange={(e) => setForm({ ...form, support_email: e.target.value })}
                placeholder="support@platform.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Support Phone</Label>
              <Input
                value={form.support_phone}
                onChange={(e) => setForm({ ...form, support_phone: e.target.value })}
                placeholder="+234..."
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Email From Name</Label>
            <Input
              value={form.email_from_name}
              onChange={(e) => setForm({ ...form, email_from_name: e.target.value })}
              placeholder="Platform Support Team"
            />
          </div>
        </CardContent>
      </Card>

      {/* Localization */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Globe className="w-4 h-4 text-primary" /> Localization
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Default Timezone</Label>
              <Select
                value={form.default_timezone}
                onValueChange={(v) => setForm({ ...form, default_timezone: v })}
              >
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TIMEZONES.map((tz) => <SelectItem key={tz} value={tz}>{tz}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Default Currency</Label>
              <Select
                value={form.default_currency}
                onValueChange={(v) => {
                  const c = CURRENCIES.find((x) => x.code === v);
                  setForm({ ...form, default_currency: v, default_currency_symbol: c?.symbol || '' });
                }}
              >
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => <SelectItem key={c.code} value={c.code}>{c.label} ({c.symbol})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Announcement Banner */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-primary" /> System Announcement
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <Label>Active</Label>
            <Switch
              checked={form.announcement_active}
              onCheckedChange={(v) => setForm({ ...form, announcement_active: v })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Announcement Text</Label>
            <Input
              value={form.announcement_text}
              onChange={(e) => setForm({ ...form, announcement_text: e.target.value })}
              placeholder="Scheduled maintenance on Sunday at 2 AM..."
            />
          </div>
          <div className="space-y-1.5">
            <Label>Announcement Type</Label>
            <Select
              value={form.announcement_type}
              onValueChange={(v) => setForm({ ...form, announcement_type: v })}
            >
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="info">Info (Blue)</SelectItem>
                <SelectItem value="warning">Warning (Amber)</SelectItem>
                <SelectItem value="success">Success (Green)</SelectItem>
                <SelectItem value="error">Error (Red)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Maintenance */}
      <Card className="border-amber-200 dark:border-amber-500/20">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2 text-amber-600">
            <Wrench className="w-4 h-4" /> Maintenance Mode
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <Label>Enable Maintenance Mode</Label>
              <p className="text-xs text-muted-foreground mt-1">
                When enabled, all school portals show a maintenance screen. Super Admin access is unaffected.
              </p>
            </div>
            <Switch
              checked={form.maintenance_mode}
              onCheckedChange={(v) => setForm({ ...form, maintenance_mode: v })}
            />
          </div>
        </CardContent>
      </Card>

      {/* SMS Billing */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Send className="w-4 h-4 text-primary" /> SMS Billing
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="space-y-1.5">
            <Label>Cost per SMS (₦)</Label>
            <Input
              type="number"
              min="1"
              step="0.5"
              value={form.sms_cost_per_message}
              onChange={(e) => setForm({ ...form, sms_cost_per_message: Number(e.target.value) || 0 })}
              placeholder="6"
            />
            <p className="text-xs text-muted-foreground">
              Amount deducted from a school's SMS credit balance for every SMS successfully sent by its SuperAgent. Change anytime — applies to the next sender run.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Save */}
      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={saving} size="lg">
          {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
          Save Settings
        </Button>
      </div>
    </div>
  );
}