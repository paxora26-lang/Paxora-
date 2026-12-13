import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Mail, CheckCircle2, XCircle, Clock, AlertCircle, RefreshCw, Play, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/apiClient';
import { toast } from 'sonner';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';

const STATUS_META = {
  delivered: { label: 'Delivered', icon: CheckCircle2, cls: 'text-emerald-600' },
  failed: { label: 'Failed', icon: XCircle, cls: 'text-red-600' },
  sending: { label: 'Sending', icon: RefreshCw, cls: 'text-amber-600' },
  pending: { label: 'Pending', icon: Clock, cls: 'text-muted-foreground' },
  retrying: { label: 'Retrying', icon: AlertCircle, cls: 'text-orange-600' },
};

export default function EmailDeliveryLog() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const [processing, setProcessing] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['email-delivery-log', currentUser?.school_id || 'none'],
    queryFn: async () => {
      return await base44.entities.NotificationJob.filter({}, '-created_date', 30);
    },
    enabled: !!currentUser?.school_id,
    refetchInterval: 15000,
    staleTime: 10000,
  });

  const jobs = data || [];
  const delivered = jobs.filter((j) => j.status === 'delivered').length;
  const failed = jobs.filter((j) => j.status === 'failed').length;
  const pending = jobs.filter(
    (j) => j.status === 'pending' || j.status === 'retrying' || j.status === 'sending'
  ).length;

  const handleProcessQueue = async () => {
    setProcessing(true);
    try {
      const res = await apiFetch('/api/email/queue/process', {
        method: 'POST',
        body: JSON.stringify({ limit: 40 }),
      });
      await queryClient.invalidateQueries({ queryKey: ['email-delivery-log'] });
      toast.success(
        `Processed ${res?.processed ?? 0}: ${res?.delivered ?? 0} delivered, ${res?.retrying ?? 0} retrying, ${res?.failed ?? 0} failed`
      );
    } catch (err) {
      toast.error(err?.message || 'Queue processing failed');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <Card className="rounded-2xl">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Mail className="w-4 h-4 text-primary" /> Email Delivery Log
          </CardTitle>
          <div className="flex items-center gap-3 text-xs tabular-nums">
            <span className="text-emerald-600 font-semibold">{delivered} delivered</span>
            <span className="text-muted-foreground">·</span>
            <span className="text-red-500 font-semibold">{failed} failed</span>
            <span className="text-muted-foreground">·</span>
            <span className="text-muted-foreground font-semibold">{pending} pending</span>
            {pending > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={handleProcessQueue}
                disabled={processing}
                className="h-8 rounded-full px-3 text-xs ml-1"
              >
                {processing ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Play className="w-3.5 h-3.5 mr-1" />}
                Process Queue
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-6">
            <RefreshCw className="w-5 h-5 text-muted-foreground animate-spin" />
          </div>
        ) : jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            No email deliveries yet. Broadcasts, fee reminders, and result emails will appear here.
          </p>
        ) : (
          <div className="space-y-2 max-h-[320px] overflow-y-auto">
            {jobs.map((j) => {
              const meta = STATUS_META[j.status] || STATUS_META.pending;
              const Icon = meta.icon;
              return (
                <div key={j.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-muted/30 text-sm">
                  <div className="shrink-0">
                    <Icon className={`w-4 h-4 ${meta.cls}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-foreground text-xs truncate">{j.recipient_name || j.recipient}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {[j.subject || j.notification_type, j.provider ? j.provider.toUpperCase() : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {j.error_message && (
                      <p className="text-xs text-red-500 truncate mt-0.5">{j.error_message}</p>
                    )}
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <span className={`text-xs font-semibold ${meta.cls}`}>{meta.label}</span>
                    {j.sent_time && (
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {new Date(j.sent_time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
