import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MessageSquare, Plus, Trash2, Mail, MailCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import PageHeader from '@/components/shared/PageHeader';
import Paginator from '@/components/ui/Pagination';
import { format, isValid } from 'date-fns';
import { sendSchoolBroadcast } from '@/lib/schoolMessageFallback';
import { apiFetch } from '@/lib/apiClient';
import EmailDeliveryLog from '@/components/dashboard/EmailDeliveryLog';

const emptyForm = { title: '', body: '', target: 'all', send_email: false };
const PER_PAGE = 20;

export default function AdminMessages() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);

  const { data: messagePage, isLoading } = useQuery({
    queryKey: ['messages', currentUser?.school_id || 'none', page],
    queryFn: () => base44.entities.Message.listPaginated({ sort: '-created_date', page, perPage: PER_PAGE }),
    enabled: !!currentUser?.school_id,
    placeholderData: keepPreviousData,
  });
  const messages = messagePage?.records || [];
  const totalMessages = messagePage?.total ?? 0;

  const { data: emailConfigData } = useQuery({
    queryKey: ['school-email-settings', currentUser?.school_id || 'none'],
    queryFn: () => apiFetch('/api/email/settings'),
    enabled: !!currentUser?.school_id,
    staleTime: 60000,
  });
  const emailSettings = emailConfigData?.settings || null;
  const capabilities = emailConfigData?.capabilities || {};
  const emailChannelEnabled = emailSettings?.enable_broadcast_emails !== false;
  const emailConfigured = Boolean(capabilities?.centralConfigured || emailSettings?.sender_mode === 'gmail_workspace');

  useEffect(() => {
    if (emailConfigured && emailChannelEnabled) {
      setForm(p => (p.send_email ? p : { ...p, send_email: true }));
    }
  }, [emailConfigured, emailChannelEnabled]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.body.trim()) { toast.error('Title and message are required'); return; }
    setLoading(true);
    try {
      const data = await sendSchoolBroadcast({
        school_id: currentUser?.school_id,
        full_name: currentUser?.full_name,
        title: form.title,
        body: form.body,
        target: form.target,
        send_email: form.send_email,
      });
      queryClient.invalidateQueries({ queryKey: ['messages'] });
      queryClient.invalidateQueries({ queryKey: ['email-delivery-log'] });
      if (data.delivered > 0) {
        toast.success(`Message sent — ${data.delivered} email(s) delivered${data.remaining ? `, ${data.remaining} queued` : ''}.`);
      } else if (data.email_queued > 0 && data.pending_reason) {
        toast.warning(`Message saved + ${data.email_queued} email(s) queued. ${data.pending_reason}`);
      } else if (data.email_queued > 0) {
        toast.success(`Message sent — ${data.email_queued} email(s) queued for delivery.`);
      } else if (data.pending_reason) {
        toast.warning(data.pending_reason);
      } else {
        toast.success('Message sent to portal inbox');
      }
      setForm(emptyForm);
      setShowForm(false);
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.message || 'Failed to send message');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await base44.entities.Message.delete(id);
      queryClient.invalidateQueries({ queryKey: ['messages'] });
      toast.success('Message deleted');
    } catch (err) {
      toast.error(err?.message || 'Failed to delete message');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Messages" subtitle="Broadcast messages to staff, students, and parents"
        actions={
          <Button onClick={() => setShowForm(!showForm)} className="w-full sm:w-auto rounded-full min-h-[42px]">
            <Plus className="w-4 h-4 mr-1.5" /> New Message
          </Button>
        }
      />

      <div className="flex items-center gap-2 flex-wrap text-xs">
        <span className={`inline-flex items-center gap-1.5 font-semibold ${emailConfigured && emailChannelEnabled ? 'text-emerald-600' : 'text-amber-600'}`}>
          {emailConfigured && emailChannelEnabled ? <MailCheck className="w-3.5 h-3.5" /> : <Mail className="w-3.5 h-3.5" />}
          {!emailChannelEnabled
            ? 'Broadcast emails disabled in School Settings'
            : emailConfigured
              ? `Email delivery ready · ${emailSettings?.from_name ? `${emailSettings.from_name} via PaxoraEdu` : (capabilities?.provider || 'Central')}`
              : 'Email queue active · awaiting server Resend/SMTP configuration'}
        </span>
      </div>

      {showForm && (
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">New Message</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleSend} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Title *</Label>
                  <Input className="min-h-[44px]" placeholder="Message title" value={form.title} onChange={e => setForm(p => ({ ...p, title: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Send To *</Label>
                  <Select
                    value={form.target}
                    onValueChange={(v) => setForm(p => ({ ...p, target: v }))}
                  >
                    <SelectTrigger className="min-h-[44px]">
                      <SelectValue placeholder="Select audience" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Everyone</SelectItem>
                      <SelectItem value="staff">Staff Only</SelectItem>
                      <SelectItem value="students">Students Only</SelectItem>
                      <SelectItem value="parents">Parents Only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Message *</Label>
                <Textarea placeholder="Type your message..." value={form.body} onChange={e => setForm(p => ({ ...p, body: e.target.value }))} rows={4} />
              </div>
              {emailChannelEnabled && (
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.send_email}
                    onChange={e => setForm(p => ({ ...p, send_email: e.target.checked }))}
                    className="w-4 h-4 rounded border-input"
                  />
                  <span className="text-sm">
                    Also queue &amp; send via Email{emailSettings?.reply_to_email ? ` (Reply-To: ${emailSettings.reply_to_email})` : ''}
                  </span>
                </label>
              )}
              <div className="flex gap-2.5">
                <Button type="button" variant="outline" className="rounded-full min-h-[44px] flex-1 sm:flex-initial px-5" onClick={() => setShowForm(false)}>Cancel</Button>
                <Button type="submit" disabled={loading} className="rounded-full min-h-[44px] flex-1 sm:flex-initial px-6">{loading ? 'Sending...' : 'Send Message'}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {isLoading ? (
          <div className="p-8 text-center bg-card rounded-2xl border border-border text-sm text-muted-foreground">
            Loading messages...
          </div>
        ) : messages.length === 0 ? (
          <div className="p-12 text-center bg-card rounded-2xl border border-border">
            <MessageSquare className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-muted-foreground">No messages sent yet</p>
          </div>
        ) : (
          [...messages].sort((a, b) => {
            const ta = a.created_date ? new Date(a.created_date).getTime() : 0;
            const tb = b.created_date ? new Date(b.created_date).getTime() : 0;
            return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
          }).map(m => {
            const parsedDate = m.created_date ? new Date(m.created_date) : null;
            const dateLabel = parsedDate && isValid(parsedDate) ? format(parsedDate, 'PPp') : '';
            return (
              <div key={m.id} className="bg-card rounded-2xl border border-border p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-foreground mb-1">{m.title}</p>
                    <p className="text-sm text-muted-foreground mb-2 whitespace-pre-line">{m.body}</p>
                    <p className="text-xs text-muted-foreground capitalize">
                      {[m.target === 'all' ? 'Everyone' : m.target, `By ${m.sent_by}`, dateLabel].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <Button size="icon" variant="ghost" aria-label="Delete message" className="text-destructive rounded-full h-9 w-9 shrink-0" onClick={() => handleDelete(m.id)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            );
          }))}
      </div>
      <Paginator total={totalMessages} page={page} perPage={PER_PAGE} onPage={setPage} />
      <EmailDeliveryLog />
    </div>
  );
}