import React from 'react';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';
import { useSubscriptionLimits } from '@/hooks/useSubscriptionLimits';
import { Clock, Users, UserCheck, Heart, GitBranch } from 'lucide-react';

/**
 * Notification banner that shows subscription and limit warnings.
 * Renders in the admin portal to alert school admins about:
 * - Subscription expiring soon
 * - Student/staff/parent/branch limits near capacity
 */
export default function NotificationBanner() {
  const { plan, isExpired, planUser } = useSchoolPlan();
  const { usage, limits } = useSubscriptionLimits();

  const warnings = [];

  // ── Subscription expiry ──────────────────────────────────────────────
  if (plan !== 'none' && planUser?.plan_expires_at) {
    const expiry = new Date(planUser.plan_expires_at);
    if (!isNaN(expiry.getTime())) {
      const daysLeft = Math.ceil((expiry.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      if (isExpired) {
        warnings.push({
          type: 'error',
          icon: Clock,
          title: 'Subscription Expired',
          message: 'Your school subscription has expired. Some features may be unavailable. Please contact the platform administrator.',
        });
      } else if (daysLeft <= 14 && daysLeft > 0) {
        warnings.push({
          type: 'warning',
          icon: Clock,
          title: `Subscription expires in ${daysLeft} day${daysLeft !== 1 ? 's' : ''}`,
          message: 'Renew your subscription to avoid service interruption.',
        });
      }
    }
  }

  // ── Limit warnings (80%+ usage) ─────────────────────────────────────
  if (usage) {
    const checkLimit = (current, max, label, icon) => {
      if (!max || max <= 0) return null;
      const pct = (current / max) * 100;
      if (pct >= 100) {
        return { type: 'error', icon, title: `${label} Limit Reached`, message: `You've reached the maximum of ${max} ${label.toLowerCase()}. Contact the platform admin to increase your limit.` };
      }
      if (pct >= 80) {
        return { type: 'warning', icon, title: `${label} Near Capacity`, message: `${current} of ${max} ${label.toLowerCase()} used (${Math.round(pct)}%). Consider upgrading your plan.` };
      }
      return null;
    };

    const studentWarn = checkLimit(usage.students, limits.students, 'Students', Users);
    const staffWarn = checkLimit(usage.staff, limits.staff, 'Staff', UserCheck);
    const parentWarn = checkLimit(usage.parents, limits.parents, 'Parents', Heart);
    // Branch warnings only apply to schools with multi-branch enabled.
    // Non-branch schools always show "1 of 1" (the hidden default branch),
    // which is a false alarm that clutters the dashboard.
    const branchWarn = planUser?.has_branches
      ? checkLimit(usage.branches, limits.branches, 'Branches', GitBranch)
      : null;

    [studentWarn, staffWarn, parentWarn, branchWarn].filter(Boolean).forEach((w) => warnings.push(w));
  }

  if (warnings.length === 0) return null;

  const styles = {
    error: 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/20 text-red-700 dark:text-red-400',
    warning: 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/20 text-amber-700 dark:text-amber-400',
    info: 'bg-blue-50 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/20 text-blue-700 dark:text-blue-400',
  };

  return (
    <div className="space-y-2 mb-5">
      {warnings.slice(0, 3).map((w, i) => (
        <div
          key={i}
          className={`flex items-start gap-3 p-3 rounded-xl border ${styles[w.type] || styles.info}`}
        >
          <w.icon className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-medium">{w.title}</p>
            <p className="text-xs opacity-90 mt-0.5">{w.message}</p>
          </div>
        </div>
      ))}
    </div>
  );
}