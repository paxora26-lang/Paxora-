import React from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';

/**
 * Displays a subscription limit rejection card when a CSV import
 * would exceed the school's configured capacity.
 *
 * Shows:
 *   • Current usage
 *   • Maximum allowed
 *   • Records in CSV
 *   • Available slots
 *   • Reason for rejection
 *
 * Props:
 *   current       — number of existing records
 *   max           — maximum allowed by subscription
 *   csvCount      — number of valid records in the CSV
 *   resourceLabel — 'Students' | 'Staff' | 'Parents' | 'Branches'
 */
export default function SubscriptionLimitGate({ current, max, csvCount, resourceLabel }) {
  const available = Math.max(0, (max || 0) - (current || 0));

  return (
    <div className="rounded-xl border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-5 space-y-4">
      <div className="flex items-center gap-2.5">
        <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400" />
        <h4 className="font-semibold text-amber-700 dark:text-amber-400">
          Subscription Limit Exceeded
        </h4>
      </div>

      <p className="text-sm text-amber-600 dark:text-amber-500">
        This import cannot proceed because it would exceed your{' '}
        <strong>{resourceLabel}</strong> subscription limit.{' '}
        Please reduce the number of records or contact the platform administrator to upgrade your subscription.
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Current Usage" value={current ?? 0} />
        <Stat label="Maximum Allowed" value={max ?? 0} />
        <Stat label="Records in CSV" value={csvCount ?? 0} />
        <Stat label="Available Slots" value={available} tone="danger" />
      </div>

      <div className="flex items-start gap-2 rounded-lg bg-amber-100/60 dark:bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-400">
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
        <p>
          You have <strong>{available}</strong> available {resourceLabel.toLowerCase()} slots,
          but this import contains <strong>{csvCount}</strong> valid{' '}
          {resourceLabel.toLowerCase()}. The import has been rejected to prevent exceeding your subscription capacity.
        </p>
      </div>
    </div>
  );
}

function Stat({ label, value, tone = 'default' }) {
  const tones = {
    default: 'text-foreground',
    danger: 'text-red-600 dark:text-red-400',
  };
  return (
    <div className="rounded-lg bg-white/60 dark:bg-black/10 border border-amber-200 dark:border-amber-500/20 p-3 text-center">
      <p className={`text-xl font-bold ${tones[tone] || tones.default}`}>{value}</p>
      <p className="text-xs text-amber-600/80 dark:text-amber-400/80 mt-0.5">{label}</p>
    </div>
  );
}