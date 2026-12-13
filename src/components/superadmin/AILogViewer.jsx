import React from 'react';
import { CheckCircle2, XCircle, Clock } from 'lucide-react';

export default function AILogViewer({ logs = [] }) {
  if (logs.length === 0) {
    return <p className="text-sm text-muted-foreground text-center py-8">No AI activity logs yet.</p>;
  }

  return (
    <div className="space-y-2 max-h-[400px] overflow-y-auto">
      {logs.map((log) => (
        <div key={log.id} className="flex items-start gap-3 p-3 rounded-xl bg-muted/30 border border-border/50">
          <div className="shrink-0 mt-0.5">
            {log.success ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            ) : (
              <XCircle className="w-4 h-4 text-red-500" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-foreground capitalize">{(log.action || '').replace(/_/g, ' ')}</p>
              <span className="text-xs text-muted-foreground whitespace-nowrap flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {log.timestamp ? new Date(log.timestamp).toLocaleString() : ''}
              </span>
            </div>
            {log.failure_reason && (
              <p className="text-xs text-red-500 mt-0.5">{log.failure_reason}</p>
            )}
            <div className="flex flex-wrap gap-3 mt-1 text-xs text-muted-foreground">
              {log.duration_ms > 0 && <span>{log.duration_ms}ms</span>}
              {log.api_calls > 0 && <span>{log.api_calls} API calls</span>}
              {log.messages_generated > 0 && <span>{log.messages_generated} messages</span>}
              {log.emails_sent > 0 && <span>{log.emails_sent} emails</span>}
              {log.sms_sent > 0 && <span>{log.sms_sent} SMS</span>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}