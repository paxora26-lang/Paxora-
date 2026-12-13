import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Power, Pause, Play, Zap, Bot, AlertCircle, CheckCircle2, Clock } from 'lucide-react';

const STATUS_STYLES = {
  online: { badge: 'bg-emerald-100 text-emerald-700', dot: 'bg-emerald-500' },
  offline: { badge: 'bg-slate-100 text-slate-600', dot: 'bg-slate-400' },
  sleeping: { badge: 'bg-blue-100 text-blue-700', dot: 'bg-blue-500' },
  running: { badge: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500' },
  paused: { badge: 'bg-orange-100 text-orange-700', dot: 'bg-orange-500' },
  disabled: { badge: 'bg-red-100 text-red-700', dot: 'bg-red-500' },
};

export default function AISchoolStatusCard({ school, config, status, onAction, acting }) {
  const st = status?.status || 'offline';
  const style = STATUS_STYLES[st] || STATUS_STYLES.offline;
  const isPlanB = config?.plan === 'plan_b';
  const aiEnabled = config?.ai_enabled;
  const isActing = acting === school?.id;

  return (
    <div className="bg-card rounded-2xl border border-border p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-sm text-foreground truncate">{school?.school_name || 'Unknown'}</p>
          <p className="text-xs text-muted-foreground">{school?.school_identifier || '—'}</p>
        </div>
        <div className={`flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium shrink-0 ${style.badge}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
          <span className="capitalize">{st}</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Badge variant={isPlanB ? 'default' : 'secondary'} className="text-xs">
          {config?.plan || 'none'}
        </Badge>
        {aiEnabled ? (
          <Badge className="text-xs bg-emerald-100 text-emerald-700">AI On</Badge>
        ) : (
          <Badge variant="outline" className="text-xs">AI Off</Badge>
        )}
        {config?.agent_id && (
          <Badge variant="outline" className="text-xs gap-1">
            <Bot className="w-3 h-3" /> Agent
          </Badge>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="bg-muted/40 rounded-lg py-2">
          <p className="text-sm font-bold text-foreground">{status?.total_jobs_completed || 0}</p>
          <p className="text-[10px] text-muted-foreground">Completed</p>
        </div>
        <div className="bg-muted/40 rounded-lg py-2">
          <p className="text-sm font-bold text-red-500">{status?.total_jobs_failed || 0}</p>
          <p className="text-[10px] text-muted-foreground">Failed</p>
        </div>
        <div className="bg-muted/40 rounded-lg py-2">
          <p className="text-sm font-bold text-foreground">{status?.average_scan_duration ? `${Math.round(status.average_scan_duration)}s` : '—'}</p>
          <p className="text-[10px] text-muted-foreground">Avg Scan</p>
        </div>
      </div>

      {/* Last/Next scan */}
      {(status?.last_successful_scan || config?.next_scan) && (
        <div className="space-y-1 text-xs text-muted-foreground">
          {status?.last_successful_scan && (
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3 h-3 text-emerald-500" />
              <span>Last: {new Date(status.last_successful_scan).toLocaleString()}</span>
            </div>
          )}
          {config?.next_scan && (
            <div className="flex items-center gap-1.5">
              <Clock className="w-3 h-3" />
              <span>Next: {new Date(config.next_scan).toLocaleString()}</span>
            </div>
          )}
        </div>
      )}

      {status?.failure_reason && (
        <div className="flex items-start gap-1.5 text-xs text-red-600 bg-red-50 dark:bg-red-500/10 rounded-lg p-2">
          <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" />
          <span className="line-clamp-2">{status.failure_reason}</span>
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap gap-1.5 pt-1">
        {!aiEnabled ? (
          <Button size="sm" variant="default" disabled={!isPlanB || isActing} onClick={() => onAction(school.id, 'set_ai_state', { state: 'enable' })} className="h-7 text-xs">
            <Power className="w-3 h-3" /> Enable
          </Button>
        ) : (
          <>
            {st === 'paused' ? (
              <Button size="sm" variant="outline" disabled={isActing} onClick={() => onAction(school.id, 'set_ai_state', { state: 'resume' })} className="h-7 text-xs">
                <Play className="w-3 h-3" /> Resume
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={isActing} onClick={() => onAction(school.id, 'set_ai_state', { state: 'pause' })} className="h-7 text-xs">
                <Pause className="w-3 h-3" /> Pause
              </Button>
            )}
            <Button size="sm" variant="outline" disabled={isActing} onClick={() => onAction(school.id, 'set_ai_state', { state: 'disable' })} className="h-7 text-xs text-red-600">
              <Power className="w-3 h-3" /> Disable
            </Button>
          </>
        )}
        <Button size="sm" variant="secondary" disabled={!aiEnabled || isActing} onClick={() => onAction(school.id, 'force_scan')} className="h-7 text-xs">
          <Zap className="w-3 h-3" /> Scan
        </Button>
      </div>

      {!isPlanB && (
        <p className="text-[10px] text-amber-600">Upgrade to Plan B to enable AI</p>
      )}
    </div>
  );
}