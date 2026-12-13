import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { CreditCard, AlertTriangle, Clock } from 'lucide-react';
import { getPlanLabel, getSubStatusLabel, getExpiryWarning, getDaysUntilExpiry, formatDate } from '@/lib/schoolAdminUtils';
import PageHeader from '@/components/shared/PageHeader';
import { AppListCard } from '@/components/mobile';

export default function Subscriptions() {
  const navigate = useNavigate();
  const { data: schools = [], isLoading } = useQuery({
    queryKey: ['superadmin-schools-all'],
    queryFn: () => superAdmin.entities.School.list('-created_date', 500),
    staleTime: 30000,
  });

  const expired = schools.filter((s) => getDaysUntilExpiry(s) !== null && getDaysUntilExpiry(s) < 0);
  const expiringSoon = schools.filter((s) => {
    const days = getDaysUntilExpiry(s);
    return days !== null && days >= 0 && days <= 30;
  });
  const active = schools.filter((s) => {
    const days = getDaysUntilExpiry(s);
    return days !== null && days > 30;
  });

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <PageHeader title="Subscription Management" subtitle="Monitor and manage all school subscriptions" />

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <SubStat title="Total" value={schools.length} color="bg-slate-700" />
        <SubStat title="Active" value={active.length} color="bg-emerald-500" />
        <SubStat title="Expiring ≤30d" value={expiringSoon.length} color="bg-amber-500" />
        <SubStat title="Expired" value={expired.length} color="bg-red-500" />
      </div>

      {expired.length > 0 && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded-2xl p-4 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0" />
          <p className="text-sm text-red-700 dark:text-red-400 font-medium">{expired.length} school{expired.length > 1 ? 's have' : ' has'} expired subscriptions. Renew or update them to restore access.</p>
        </div>
      )}

      {expiringSoon.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-2xl p-4 flex items-center gap-3">
          <Clock className="w-5 h-5 text-amber-600 flex-shrink-0" />
          <p className="text-sm text-amber-700 dark:text-amber-400 font-medium">{expiringSoon.length} school{expiringSoon.length > 1 ? 's are' : ' is'} expiring within 30 days.</p>
        </div>
      )}

      {/* Subscriptions list & table */}
      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        {isLoading ? (
          <div className="text-center py-12"><div className="w-6 h-6 border-4 border-muted border-t-primary rounded-full animate-spin mx-auto" /></div>
        ) : schools.length === 0 ? (
          <div className="text-center py-12"><p className="text-sm text-muted-foreground">No schools found.</p></div>
        ) : (
          <>
            <div className="md:hidden p-3 space-y-2.5">
              {schools.map((school) => {
                const sub = getSubStatusLabel(school);
                const warning = getExpiryWarning(school);
                const days = getDaysUntilExpiry(school);
                const tone = days !== null && days < 0 ? 'error' : days !== null && days <= 30 ? 'warning' : 'success';
                return (
                  <AppListCard
                    key={school.id}
                    icon={CreditCard}
                    iconBgClass="bg-primary/10 text-primary"
                    title={school.school_name}
                    subtitle={school.school_identifier}
                    meta={getPlanLabel(school.plan)}
                    statusText={warning ? warning.label : sub.label}
                    statusTone={tone}
                    rightMeta={days !== null ? (days < 0 ? `${Math.abs(days)}d ago` : `${days}d left`) : formatDate(school.subscription_expiry_date)}
                    onClick={() => navigate(`/superadmin/schools/${school.id}`)}
                  />
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50">
                  <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider">
                    <th className="px-4 py-3 font-medium">School</th>
                    <th className="px-4 py-3 font-medium">Plan</th>
                    <th className="px-4 py-3 font-medium">Start Date</th>
                    <th className="px-4 py-3 font-medium">Expiry Date</th>
                    <th className="px-4 py-3 font-medium">Days Left</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {schools.map((school) => {
                    const sub = getSubStatusLabel(school);
                    const warning = getExpiryWarning(school);
                    const days = getDaysUntilExpiry(school);
                    return (
                      <tr key={school.id} onClick={() => navigate(`/superadmin/schools/${school.id}`)} className="hover:bg-muted/30 transition-colors cursor-pointer">
                        <td className="px-4 py-3">
                          <p className="font-medium text-foreground">{school.school_name}</p>
                          <p className="text-xs text-muted-foreground font-mono">{school.school_identifier}</p>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{getPlanLabel(school.plan)}</td>
                        <td className="px-4 py-3 text-muted-foreground">{formatDate(school.subscription_start_date)}</td>
                        <td className="px-4 py-3 text-muted-foreground">{formatDate(school.subscription_expiry_date)}</td>
                        <td className="px-4 py-3 tabular-nums">
                          {days !== null ? (
                            <span className={days < 0 ? 'text-red-600 font-medium' : days <= 30 ? 'text-amber-600 font-medium' : 'text-muted-foreground'}>
                              {days < 0 ? `${Math.abs(days)} days ago` : `${days} days`}
                            </span>
                          ) : '—'}
                        </td>
                        <td className="px-4 py-3">
                          {warning ? (
                            <span className={`text-xs px-2 py-1 rounded-full ${warning.bg} ${warning.text} font-medium`}>{warning.label}</span>
                          ) : (
                            <span className={`text-xs px-2 py-1 rounded-full ${sub.bg} ${sub.text} font-medium`}>{sub.label}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SubStat({ title, value, color }) {
  return (
    <div className="bg-card rounded-2xl border border-border p-4 space-y-2">
      <div className={`w-8 h-8 rounded-lg ${color} text-white flex items-center justify-center`}>
        <CreditCard className="w-4 h-4" />
      </div>
      <p className="text-2xl font-bold text-foreground tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{title}</p>
    </div>
  );
}