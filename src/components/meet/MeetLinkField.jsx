import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Sparkles, ExternalLink, Plug, Unplug, Loader2 } from 'lucide-react';
import { useGoogleMeet } from '@/hooks/useGoogleMeet';
import { toast } from 'sonner';

/**
 * Reusable Google Meet link input field.
 * - If the user has connected their Google account: shows "Auto-generate" + "Disconnect" buttons.
 * - If not connected: shows "Connect Google Account" button.
 * - Always shows a "Create New Meet" quick-link button (opens meet.google.com/new).
 * - Manual URL entry is always available via the text input.
 *
 * Props:
 *   value       — current meet_url string
 *   onChange    — (url) => void
 *   sessionData — { title, scheduled_date, scheduled_time, duration_minutes, description }
 *                 used to create the Calendar event when auto-generating
 */
export default function MeetLinkField({ value, onChange, sessionData }) {
  const { connected, generating, connect, disconnect, createMeet } = useGoogleMeet();

  const handleGenerate = async () => {
    const url = await createMeet(sessionData);
    if (url) {
      onChange(url);
      toast.success('Google Meet link generated');
    } else {
      toast.error('Failed to generate Meet link. Make sure your Google account is connected.');
    }
  };

  return (
    <div className="space-y-2">
      <Label>Google Meet Link *</Label>
      <Input
        placeholder="https://meet.google.com/xxx-xxxx-xxx"
        value={value || ''}
        onChange={e => onChange(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        {connected === null && (
          <Button type="button" variant="outline" size="sm" disabled>
            <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> Checking connection...
          </Button>
        )}
        {connected === false && (
          <Button type="button" variant="outline" size="sm" onClick={connect}>
            <Plug className="w-3.5 h-3.5 mr-1" /> Connect Google Account
          </Button>
        )}
        {connected === true && (
          <>
            <Button
              type="button"
              size="sm"
              onClick={handleGenerate}
              disabled={generating || !sessionData?.title}
            >
              <Sparkles className="w-3.5 h-3.5 mr-1" />
              {generating ? 'Generating...' : 'Auto-generate Meet Link'}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={disconnect}>
              <Unplug className="w-3.5 h-3.5 mr-1" /> Disconnect
            </Button>
          </>
        )}
        <Button type="button" variant="outline" size="sm" asChild>
          <a href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer">
            <ExternalLink className="w-3.5 h-3.5 mr-1" /> Create New Meet
          </a>
        </Button>
      </div>
      {connected === false && (
        <p className="text-xs text-muted-foreground">
          Connect your Google account to auto-generate Meet links, or use "Create New Meet" to manually create and copy a link.
        </p>
      )}
      {connected === true && !sessionData?.title && (
        <p className="text-xs text-muted-foreground">
          Enter a title first to auto-generate a Meet link.
        </p>
      )}
    </div>
  );
}