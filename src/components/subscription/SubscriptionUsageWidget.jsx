import React from 'react';
import { GraduationCap, Users, Heart, Building2, AlertTriangle } from 'lucide-react';
import UsageProgress from './UsageProgress';

/**
 * Dashboard widget that displays the school's current subscription usage
 * across all four resource categories (students, staff, parents, branches).
 *
 * Props:
 *  - limits: { students, staff, parents, branches }
 *  - usage:  { students, staff, parents, branches }
 */
export default function SubscriptionUsageWidget({ limits, usage }) {
  const items = [
    { key: 'students', label: 'Students', icon: GraduationCap },
    { key: 'staff', label: 'Staff', icon: Users },
    { key: 'parents', label: 'Parents', icon: Heart },
  ];

  // Only show branches row for schools that have branches enabled
  const hasBranches = (limits.branches ?? 0) > 0 || (usage.branches ?? 0) > 1;
  if (hasBranches) {
    items.push({ key: 'branches', label: 'Branches', icon: Building2 });
  }

  const hasWarning = items.some(item => {
    const pct = limits[item.key] > 0 ? (usage[item.key] / limits[item.key]) * 100 : 0;
    return pct >= 80;
  });

  return (
    <div className="card space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-foreground text-sm">Subscription Usage</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Current usage vs configured limits</p>
        </div>
        {hasWarning && (
          <div className="flex items-center gap-1 text-amber-600">
            <AlertTriangle className="w-4 h-4" />
            <span className="text-xs font-medium">Attention</span>
          </div>
        )}
      </div>
      <div className="card-grid sm:grid-cols-2">
        {items.map(item => (
          <UsageProgress
            key={item.key}
            current={usage[item.key] || 0}
            max={limits[item.key] || 0}
            label={item.label}
            icon={item.icon}
          />
        ))}
      </div>
    </div>
  );
}