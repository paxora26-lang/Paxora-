import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Mail, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const GMAIL_RE = /^[a-zA-Z0-9._%+-]+@gmail\.com$/;

/**
 * ParentGmailPrompt — first-visit popup that collects a parent's Gmail
 * address (only @gmail.com is accepted). Shown by ParentDashboard whenever
 * the parent record has no gmail; once saved, it never appears again.
 * "Later" dismisses for the current session but it reappears next visit
 * until a valid Gmail is entered.
 */
export default function ParentGmailPrompt({ parentId }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(true);
  const [gmail, setGmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async () => {
    const value = gmail.trim().toLowerCase();
    if (!GMAIL_RE.test(value)) {
      setError('Please enter a valid Gmail address (must end with @gmail.com).');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await base44.entities.Parent.update(parentId, { gmail: value });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-data-parent'] });
      toast.success('Gmail saved — school notifications will be sent there.');
      setOpen(false);
    } catch (err) {
      toast.error(err?.message || 'Could not save Gmail. Try again later.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="w-5 h-5 text-primary" /> Add your Gmail
          </DialogTitle>
          <DialogDescription>
            We use your Gmail address to send school notifications, fee reminders, and report cards.
            Please enter your Gmail below — only <span className="font-medium text-foreground">@gmail.com</span> addresses are accepted.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label>Gmail Address</Label>
            <Input
              type="email"
              placeholder="yourname@gmail.com"
              value={gmail}
              onChange={e => { setGmail(e.target.value); setError(''); }}
              onKeyDown={e => { if (e.key === 'Enter') handleSave(); }}
              autoFocus
            />
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>
          <div className="flex justify-between items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={saving}>Later</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Save Gmail
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}