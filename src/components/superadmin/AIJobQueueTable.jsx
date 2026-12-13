import React from 'react';
import { Button } from '@/components/ui/button';
import { RotateCcw, X } from 'lucide-react';

const STATUS_VARIANTS = {
  pending: 'secondary',
  running: 'default',
  completed: 'default',
  failed: 'destructive',
  retrying: 'secondary',
  cancelled: 'outline',
};

const STATUS_COLORS = {
  pending: 'bg-slate-100 text-slate-600',
  running: 'bg-amber-100 text-amber-700',
  completed: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
  retrying: 'bg-orange-100 text-orange-700',
  cancelled: 'bg-slate-100 text-slate-500',
};

export default function AIJobQueueTable({ jobs = [], onRetry, onCancel, acting }) {
  if (jobs.length === 0) {
    return <p className="text-sm text-muted-foreground text-center py-8">No jobs in the queue.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left border-b border-border text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Type</th>
            <th className="py-2 px-3 font-medium">Status</th>
            <th className="py-2 px-3 font-medium">Priority</th>
            <th className="py-2 px-3 font-medium">Scheduled</th>
            <th className="py-2 px-3 font-medium">Retries</th>
            <th className="py-2 px-3 font-medium">Error</th>
            <th className="py-2 pl-3 font-medium text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id} className="border-b border-border/50 hover:bg-muted/30">
              <td className="py-2.5 pr-3">
                <p className="font-medium text-foreground text-xs capitalize">{(job.job_type || '').replace(/_/g, ' ')}</p>
              </td>
              <td className="py-2.5 px-3">
                <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize ${STATUS_COLORS[job.status] || 'bg-slate-100 text-slate-600'}`}>
                  {job.status}
                </span>
              </td>
              <td className="py-2.5 px-3 text-xs text-muted-foreground">{job.priority}</td>
              <td className="py-2.5 px-3 text-xs text-muted-foreground whitespace-nowrap">
                {job.scheduled_time ? new Date(job.scheduled_time).toLocaleString() : '—'}
              </td>
              <td className="py-2.5 px-3 text-xs text-muted-foreground">{job.retry_count || 0}</td>
              <td className="py-2.5 px-3 text-xs text-red-500 max-w-[200px] truncate" title={job.error_message || ''}>
                {job.error_message || '—'}
              </td>
              <td className="py-2.5 pl-3 text-right">
                <div className="flex justify-end gap-1">
                  {(job.status === 'failed' || job.status === 'retrying') && (
                    <Button size="icon" variant="ghost" className="h-7 w-7" disabled={acting === job.id} onClick={() => onRetry(job.id)} title="Retry">
                      <RotateCcw className="w-3.5 h-3.5" />
                    </Button>
                  )}
                  {(job.status === 'pending' || job.status === 'retrying') && (
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" disabled={acting === job.id} onClick={() => onCancel(job.id)} title="Cancel">
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}