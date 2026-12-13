// Shared utilities for the Super Admin School Management module.
// Pure helper functions — no side effects, safe to import from any page.

export function getSubscriptionStatus(school) {
  if (!school) return 'none';
  if (school.status === 'suspended') return 'suspended';
  if (school.status === 'disabled') return 'disabled';

  const expiry = school.subscription_expiry_date;
  if (!expiry) return school.plan && school.plan !== 'none' ? 'active' : 'none';

  const now = new Date();
  const expiryDate = new Date(expiry);
  if (now > expiryDate) return 'expired';

  return 'active';
}

export function getDaysUntilExpiry(school) {
  if (!school?.subscription_expiry_date) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const expiry = new Date(school.subscription_expiry_date);
  expiry.setHours(0, 0, 0, 0);
  const diff = expiry.getTime() - now.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function getExpiryWarning(school) {
  const days = getDaysUntilExpiry(school);
  if (days === null) return null;
  if (days < 0) return { label: 'Expired', color: 'bg-red-500', text: 'text-red-600', bg: 'bg-red-100 dark:bg-red-500/10' };
  if (days <= 7) return { label: `${days} days left`, color: 'bg-red-500', text: 'text-red-600', bg: 'bg-red-100 dark:bg-red-500/10' };
  if (days <= 15) return { label: `${days} days left`, color: 'bg-amber-500', text: 'text-amber-600', bg: 'bg-amber-100 dark:bg-amber-500/10' };
  if (days <= 30) return { label: `${days} days left`, color: 'bg-blue-500', text: 'text-blue-600', bg: 'bg-blue-100 dark:bg-blue-500/10' };
  return null;
}

export function getStatusBadge(status) {
  switch (status) {
    case 'active':
      return { label: 'Active', bg: 'bg-emerald-100 dark:bg-emerald-500/10', text: 'text-emerald-700 dark:text-emerald-400' };
    case 'suspended':
      return { label: 'Suspended', bg: 'bg-amber-100 dark:bg-amber-500/10', text: 'text-amber-700 dark:text-amber-400' };
    case 'disabled':
      return { label: 'Disabled', bg: 'bg-red-100 dark:bg-red-500/10', text: 'text-red-700 dark:text-red-400' };
    default:
      return { label: status || 'Unknown', bg: 'bg-muted', text: 'text-muted-foreground' };
  }
}

export function getPlanLabel(plan) {
  switch (plan) {
    case 'plan_a': return 'Plan A';
    case 'plan_b': return 'Plan B';
    case 'none': return 'No Plan';
    default: return plan || 'No Plan';
  }
}

export function getSubStatusLabel(school) {
  const status = getSubscriptionStatus(school);
  switch (status) {
    case 'active': return { label: 'Active', bg: 'bg-emerald-100 dark:bg-emerald-500/10', text: 'text-emerald-700 dark:text-emerald-400' };
    case 'expired': return { label: 'Expired', bg: 'bg-red-100 dark:bg-red-500/10', text: 'text-red-700 dark:text-red-400' };
    case 'suspended': return { label: 'Suspended', bg: 'bg-amber-100 dark:bg-amber-500/10', text: 'text-amber-700 dark:text-amber-400' };
    case 'disabled': return { label: 'Disabled', bg: 'bg-red-100 dark:bg-red-500/10', text: 'text-red-700 dark:text-red-400' };
    default: return { label: 'None', bg: 'bg-muted', text: 'text-muted-foreground' };
  }
}

export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}