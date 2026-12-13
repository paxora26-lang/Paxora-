import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Mail, MailCheck, Loader2, RefreshCw, Send, CheckCircle2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { apiFetch } from '@/lib/apiClient';
import { toast } from 'sonner';

export default function GmailConnectionCard({ adminUserId: _adminUserId = null }) {
  const { currentUser } = useSchoolAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [capabilities, setCapabilities] = useState({ centralConfigured: false, provider: 'none', defaultFrom: '' });
  const [form, setForm] = useState({
    sender_mode: 'central',
    from_name: '',
    reply_to_email: '',
    daily_limit: 500,
    emails_sent_today: 0,
    enable_result_emails: true,
    enable_fee_reminders: true,
    enable_broadcast_emails: true,
    last_error: '',
  });

  const loadSettings = useCallback(async () => {
    if (!currentUser?.school_id) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch('/api/email/settings');
      if (res?.capabilities) setCapabilities(res.capabilities);
      if (res?.settings) {
        setForm((prev) => ({
          ...prev,
          ...res.settings,
          from_name: res.settings.from_name || '',
          reply_to_email: res.settings.reply_to_email || '',
          last_error: res.settings.last_error || '',
        }));
      }
    } catch {
      // Fallback gracefully when API is unreachable
    } finally {
      setLoading(false);
    }
  }, [currentUser?.school_id]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/api/email/settings', {
        method: 'PUT',
        body: JSON.stringify({
          sender_mode: form.sender_mode,
          from_name: form.from_name,
          reply_to_email: form.reply_to_email,
          enable_result_emails: form.enable_result_emails,
          enable_fee_reminders: form.enable_fee_reminders,
          enable_broadcast_emails: form.enable_broadcast_emails,
        }),
      });
      if (res?.settings) {
        setForm((prev) => ({ ...prev, ...res.settings }));
      }
      toast.success('Email delivery settings saved');
    } catch (err) {
      toast.error(err?.message || 'Failed to save email settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async (e) => {
    e.preventDefault();
    if (!testEmail.trim()) {
      toast.error('Enter an email address to receive the test email');
      return;
    }
    setSendingTest(true);
    try {
      const res = await apiFetch('/api/email/test', {
        method: 'POST',
        body: JSON.stringify({ to: testEmail.trim() }),
      });
      toast.success(`Test email sent via ${res?.provider || 'central'} (${res?.senderHeader || 'PaxoraEdu'})`);
      loadSettings();
    } catch (err) {
      toast.error(err?.message || 'Test email delivery failed');
    } finally {
      setSendingTest(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-5">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          <span className="text-sm text-muted-foreground">Loading school email settings...</span>
        </CardContent>
      </Card>
    );
  }

  const limit = Number(form.daily_limit || 500);
  const sentToday = Number(form.emails_sent_today || 0);
  const quotaPct = limit > 0 ? Math.min(100, Math.round((sentToday / limit) * 100)) : 0;
  const isReady = capabilities.centralConfigured || form.sender_mode === 'gmail_workspace';

  return (
    <Card className="rounded-2xl">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="flex items-center gap-2 text-base">
            {isReady ? <MailCheck className="w-4 h-4 text-emerald-600" /> : <Mail className="w-4 h-4 text-amber-600" />}
            Email Delivery &amp; Channel Controls
          </CardTitle>
          <span className={`text-xs font-semibold ${capabilities.centralConfigured ? 'text-emerald-600' : 'text-amber-600'}`}>
            {capabilities.centralConfigured
              ? `Central delivery active · ${capabilities.provider.toUpperCase()}`
              : 'Server email transport not configured'}
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground leading-relaxed">
          PaxoraEdu sends school notifications centrally as{' '}
          <span className="font-medium text-foreground">
            &ldquo;{form.from_name || 'Your School'} via PaxoraEdu&rdquo;
          </span>{' '}
          and routes parent replies to your school&apos;s Reply-To address.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label>From Display Name</Label>
            <Input
              className="min-h-[44px]"
              placeholder="e.g. Greenfield Academy"
              value={form.from_name}
              onChange={(e) => setForm((f) => ({ ...f, from_name: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Reply-To Email</Label>
            <Input
              type="email"
              className="min-h-[44px]"
              placeholder="office@yourschool.edu"
              value={form.reply_to_email}
              onChange={(e) => setForm((f) => ({ ...f, reply_to_email: e.target.value }))}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Delivery Mode</Label>
          <Select value={form.sender_mode} onValueChange={(v) => setForm((f) => ({ ...f, sender_mode: v }))}>
            <SelectTrigger className="min-h-[44px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="central">Central PaxoraEdu Delivery (Recommended)</SelectItem>
              <SelectItem value="gmail_workspace">Google Workspace Gmail (Optional OAuth)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40">
            <div>
              <p className="text-sm font-medium text-foreground">Academic Result Emails</p>
              <p className="text-xs text-muted-foreground">Deliver published term result summaries to parents</p>
            </div>
            <Switch
              checked={form.enable_result_emails}
              onCheckedChange={(v) => setForm((f) => ({ ...f, enable_result_emails: v }))}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40">
            <div>
              <p className="text-sm font-medium text-foreground">Fee Reminders</p>
              <p className="text-xs text-muted-foreground">Allow invoice &amp; balance reminders via email</p>
            </div>
            <Switch
              checked={form.enable_fee_reminders}
              onCheckedChange={(v) => setForm((f) => ({ ...f, enable_fee_reminders: v }))}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40">
            <div>
              <p className="text-sm font-medium text-foreground">School Broadcasts</p>
              <p className="text-xs text-muted-foreground">Send portal announcements via email as well as inbox</p>
            </div>
            <Switch
              checked={form.enable_broadcast_emails}
              onCheckedChange={(v) => setForm((f) => ({ ...f, enable_broadcast_emails: v }))}
            />
          </div>
        </div>

        {/* Daily Quota */}
        <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-foreground">Daily School Email Quota</span>
            <span className="font-semibold text-foreground tabular-nums">
              {sentToday.toLocaleString()} / {limit.toLocaleString()} today
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
            <div className="h-full bg-primary transition-all" style={{ width: `${quotaPct}%` }} />
          </div>
        </div>

        {form.last_error && (
          <div className="flex items-start gap-2 p-2.5 rounded-xl bg-destructive/10 text-destructive text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-words">{form.last_error}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <Button onClick={handleSave} disabled={saving} className="rounded-full min-h-[44px] px-5">
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
            Save Email Settings
          </Button>
          <Button variant="outline" onClick={loadSettings} className="rounded-full min-h-[44px] px-4">
            <RefreshCw className="w-4 h-4 mr-2" />
            Refresh Status
          </Button>
        </div>

        <form onSubmit={handleSendTest} className="pt-3 border-t border-border flex flex-col sm:flex-row gap-2">
          <Input
            type="email"
            className="min-h-[44px] flex-1"
            placeholder="recipient@example.com for test email..."
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
          />
          <Button type="submit" variant="outline" disabled={sendingTest} className="rounded-full min-h-[44px] px-4 shrink-0">
            {sendingTest ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
            Send Test Email
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
