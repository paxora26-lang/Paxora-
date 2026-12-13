import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { apiFetch } from '@/lib/apiClient';
import { supabaseCount } from '@/lib/supabaseClientRead';
import useDebouncedValue from '@/hooks/useDebouncedValue';
import Paginator from '@/components/ui/Pagination';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {
  Building2, PlusCircle, AlertTriangle, Clock, Activity, LogIn, CreditCard, TrendingUp,
  Mail, Bot, Play, RefreshCw, ShieldAlert, CheckCircle2, AlertCircle,
} from 'lucide-react';
import { getExpiryWarning, getStatusBadge, formatDate } from '@/lib/schoolAdminUtils';
import { AppSummaryCard, AppSegmentedTabs, AppListCard, AppSearchFilterBar } from '@/components/mobile';

const SCHOOLS_PER_PAGE = 20;

async function fetchFallbackOverview() {
  const [
    totalSchools,
    active,
    suspended,
    disabled,
    planA,
    planB,
    noPlan,
    recentSchools,
    recentLogins,
    recentActivity,
  ] = await Promise.all([
    supabaseCount('School', {}),
    supabaseCount('School', { filter: { status: 'active' } }),
    supabaseCount('School', { filter: { status: 'suspended' } }),
    supabaseCount('School', { filter: { status: 'disabled' } }),
    supabaseCount('School', { filter: { plan: 'plan_a' } }),
    supabaseCount('School', { filter: { plan: 'plan_b' } }),
    supabaseCount('School', { filter: { plan: 'none' } }),
    superAdmin.entities.School.list(
      '-created_date',
      10,
      'id,school_name,school_identifier,status,plan,subscription_start_date,subscription_expiry_date,created_date'
    ),
    superAdmin.entities.LoginLog.list('-login_time', 10, 'id,user_login_id,user_role,login_status,login_time'),
    superAdmin.entities.SystemAuditLog.list('-created_date', 10, 'id,description,action,user_name,school_identifier,created_date'),
  ]);

  return {
    stats: {
      totalSchools,
      active,
      suspended,
      disabled,
      planA,
      planB,
      noPlan,
      expiredCount: 0,
      expiringSoonCount: 0,
    },
    emailQueue: { delivered: 0, pending: 0, retrying: 0, failed: 0 },
    aiQueue: { pending: 0, failed: 0 },
    integrations: { geminiConfigured: false, emailConfigured: false, emailProvider: 'none', supabaseServiceRole: false },
    recentSchools: Array.isArray(recentSchools) ? recentSchools : [],
    recentLogins: Array.isArray(recentLogins) ? recentLogins : [],
    recentActivity: Array.isArray(recentActivity) ? recentActivity : [],
    recentErrors: [],
    failingEmailSchools: [],
  };
}

export default function SuperAdminDashboard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('overview');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [schoolsPage, setSchoolsPage] = useState(1);
  const [processingEmails, setProcessingEmails] = useState(false);
  const [processingAiJobs, setProcessingAiJobs] = useState(false);

  useEffect(() => {
    setSchoolsPage(1);
  }, [debouncedSearch]);

  const { data: overview, isLoading } = useQuery({
    queryKey: ['superadmin-overview'],
    queryFn: async () => {
      try {
        return await apiFetch('/api/admin/superadmin/overview');
      } catch (err) {
        if (err?.code === 'SERVER_CONFIG_MISSING' || err?.status === 503) {
          return await fetchFallbackOverview();
        }
        throw err;
      }
    },
    staleTime: 30000,
  });

  const { data: paginatedSchools, isLoading: loadingSchoolsPage } = useQuery({
    queryKey: ['superadmin-schools-page', schoolsPage, debouncedSearch],
    queryFn: () =>
      superAdmin.entities.School.listPaginated({
        sort: '-created_date',
        page: schoolsPage,
        perPage: SCHOOLS_PER_PAGE,
        search: debouncedSearch || undefined,
        searchFields: ['school_name', 'school_identifier'],
        select: 'id,school_name,school_identifier,status,plan,subscription_start_date,subscription_expiry_date,created_date',
      }),
    enabled: activeTab === 'schools' || Boolean(debouncedSearch.trim()),
    staleTime: 30000,
  });

  const stats = overview?.stats || {
    totalSchools: 0,
    active: 0,
    suspended: 0,
    disabled: 0,
    planA: 0,
    planB: 0,
    noPlan: 0,
    expiredCount: 0,
    expiringSoonCount: 0,
  };
  const emailQueue = overview?.emailQueue || { delivered: 0, pending: 0, retrying: 0, failed: 0 };
  const aiQueue = overview?.aiQueue || { pending: 0, failed: 0 };
  const integrations = overview?.integrations || {};
  const recentSchools = overview?.recentSchools || [];
  const recentLogins = overview?.recentLogins || [];
  const recentActivity = overview?.recentActivity || [];
  const recentErrors = overview?.recentErrors || [];
  const failingEmailSchools = overview?.failingEmailSchools || [];

  const activeSchoolsList = debouncedSearch.trim()
    ? (paginatedSchools?.records || [])
    : recentSchools;

  const schoolsTotalCount = debouncedSearch.trim()
    ? (paginatedSchools?.total ?? activeSchoolsList.length)
    : (paginatedSchools?.total ?? stats.totalSchools);

  const activePct = stats.totalSchools > 0 ? Math.round((stats.active / stats.totalSchools) * 100) : 0;
  const opsAlertCount = emailQueue.failed + emailQueue.retrying + aiQueue.failed;

  const handleProcessEmailQueue = async () => {
    setProcessingEmails(true);
    try {
      const res = await apiFetch('/api/email/queue/process', {
        method: 'POST',
        body: JSON.stringify({ limit: 50 }),
      });
      toast.success(
        `Email queue processed: ${res?.delivered ?? 0} delivered, ${res?.retrying ?? 0} retrying, ${res?.failed ?? 0} failed`
      );
      queryClient.invalidateQueries({ queryKey: ['superadmin-overview'] });
    } catch (err) {
      toast.error(err?.message || 'Failed to process email queue');
    } finally {
      setProcessingEmails(false);
    }
  };

  const handleProcessAiJobs = async () => {
    setProcessingAiJobs(true);
    try {
      const res = await apiFetch('/api/ai/jobs/process', {
        method: 'POST',
        body: JSON.stringify({ limit: 30 }),
      });
      toast.success(`AI jobs processed: ${res?.completed ?? 0} completed, ${res?.failed ?? 0} failed`);
      queryClient.invalidateQueries({ queryKey: ['superadmin-overview'] });
    } catch (err) {
      toast.error(err?.message || 'Failed to process AI jobs');
    } finally {
      setProcessingAiJobs(false);
    }
  };

  return (
    <div className="page-container">
      {/* Dark Summary Hero Card */}
      {isLoading ? (
        <div className="h-48 rounded-3xl skeleton" />
      ) : (
        <AppSummaryCard
          label="Platform Schools"
          value={stats.totalSchools}
          subtitle={`${stats.planB} Plan B · ${stats.planA} Plan A · ${stats.noPlan} Free`}
          badgeText="Plans"
          onBadgeClick={() => navigate('/superadmin/subscriptions')}
          metrics={[
            { label: 'Active', value: stats.active },
            { label: 'Suspended', value: stats.suspended },
            { label: 'Disabled', value: stats.disabled },
          ]}
          progress={{
            percent: activePct,
            label: 'Active fleet health',
            rightLabel: `${activePct}%`,
          }}
          actions={[
            { label: 'Add School', icon: PlusCircle, to: '/superadmin/add-school', variant: 'primary' },
            { label: 'Subscriptions', icon: CreditCard, to: '/superadmin/subscriptions', variant: 'secondary' },
          ]}
        />
      )}

      {/* Expiry & Ops Warnings */}
      {(stats.expiredCount > 0 || stats.expiringSoonCount > 0 || emailQueue.failed > 0) && (
        <div className="space-y-2">
          {stats.expiredCount > 0 && (
            <AppListCard
              title={`${stats.expiredCount} school${stats.expiredCount > 1 ? 's have' : ' has'} expired subscriptions`}
              subtitle="Tap to review renewals"
              icon={AlertTriangle}
              iconBgClass="bg-destructive/10 text-destructive"
              statusText="Expired"
              statusTone="error"
              to="/superadmin/subscriptions"
            />
          )}
          {stats.expiringSoonCount > 0 && (
            <AppListCard
              title={`${stats.expiringSoonCount} school${stats.expiringSoonCount > 1 ? 's' : ''} expiring soon`}
              subtitle="Renewal reminders recommended"
              icon={Clock}
              iconBgClass="bg-amber-500/10 text-amber-600"
              statusText="Expiring"
              statusTone="warning"
              to="/superadmin/subscriptions"
            />
          )}
          {emailQueue.failed > 0 && (
            <AppListCard
              title={`${emailQueue.failed} failed email job${emailQueue.failed > 1 ? 's' : ''} across schools`}
              subtitle="Inspect delivery errors & retry queue"
              icon={Mail}
              iconBgClass="bg-destructive/10 text-destructive"
              statusText="Attention"
              statusTone="error"
              onClick={() => setActiveTab('ops')}
            />
          )}
        </div>
      )}

      <AppSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search schools by name or code..."
      />

      <AppSegmentedTabs
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { value: 'overview', label: 'Overview' },
          { value: 'schools', label: 'Schools', count: schoolsTotalCount },
          { value: 'ops', label: 'Email & AI Ops', count: opsAlertCount > 0 ? opsAlertCount : undefined },
          { value: 'logins', label: 'Logins', count: recentLogins.length },
          { value: 'activity', label: 'Activity', count: recentActivity.length },
        ]}
      />

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Plan distribution */}
          <div className="grid grid-cols-3 gap-3">
            <div className="card text-center !p-3.5">
              <p className="text-xl font-bold text-foreground tabular-nums">{stats.noPlan}</p>
              <p className="text-xs text-muted-foreground mt-0.5">No Plan</p>
            </div>
            <div className="card text-center !p-3.5">
              <p className="text-xl font-bold text-blue-600 dark:text-blue-400 tabular-nums">{stats.planA}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Plan A</p>
            </div>
            <div className="card text-center !p-3.5">
              <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{stats.planB}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Plan B</p>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Recent / Matching Schools */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="section-title">
                  {debouncedSearch.trim() ? 'Matching Schools' : 'Recent Schools'}
                </h2>
                <button
                  type="button"
                  data-compact="true"
                  onClick={() => navigate('/superadmin/schools')}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  See all
                </button>
              </div>
              {(isLoading || (Boolean(debouncedSearch.trim()) && loadingSchoolsPage)) ? (
                <div className="space-y-2">{[...Array(3)].map((_, i) => <div key={i} className="h-16 rounded-2xl skeleton" />)}</div>
              ) : activeSchoolsList.length === 0 ? (
                <div className="card text-center py-8 text-xs text-muted-foreground">No matching schools.</div>
              ) : (
                <div className="space-y-2">
                  {activeSchoolsList.slice(0, 5).map((school) => {
                    const badge = getStatusBadge(school.status);
                    const warning = getExpiryWarning(school);
                    return (
                      <AppListCard
                        key={school.id}
                        title={school.school_name}
                        subtitle={school.school_identifier}
                        meta={school.plan === 'plan_b' ? 'Plan B' : school.plan === 'plan_a' ? 'Plan A' : 'Free'}
                        icon={Building2}
                        iconBgClass="bg-primary/10 text-primary"
                        statusText={warning ? warning.label : badge.label}
                        statusTone={
                          school.status === 'active' && !warning
                            ? 'success'
                            : school.status === 'suspended' || warning?.label === 'Expired'
                            ? 'error'
                            : 'warning'
                        }
                        to={`/superadmin/schools/${school.id}`}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            {/* Recent Logins */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="section-title">Recent Logins</h2>
                <button
                  type="button"
                  data-compact="true"
                  onClick={() => navigate('/superadmin/audit-logs')}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  See all
                </button>
              </div>
              {isLoading ? (
                <div className="space-y-2">{[...Array(3)].map((_, i) => <div key={i} className="h-16 rounded-2xl skeleton" />)}</div>
              ) : recentLogins.length === 0 ? (
                <div className="card text-center py-8 text-xs text-muted-foreground">No recent logins.</div>
              ) : (
                <div className="space-y-2">
                  {recentLogins.slice(0, 5).map((log) => (
                    <AppListCard
                      key={log.id}
                      title={log.user_login_id}
                      subtitle={log.user_role}
                      meta={formatDate(log.login_time)}
                      icon={LogIn}
                      iconBgClass={log.login_status === 'success' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-destructive/10 text-destructive'}
                      statusText={log.login_status}
                      statusTone={log.login_status === 'success' ? 'success' : 'error'}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'schools' && (
        <div className="space-y-3">
          {loadingSchoolsPage ? (
            <div className="space-y-2">{[...Array(5)].map((_, i) => <div key={i} className="h-16 rounded-2xl skeleton" />)}</div>
          ) : (paginatedSchools?.records || []).length === 0 ? (
            <div className="card text-center py-10 text-sm text-muted-foreground">No schools found.</div>
          ) : (
            <div className="space-y-2">
              {(paginatedSchools?.records || []).map((school) => {
                const badge = getStatusBadge(school.status);
                const warning = getExpiryWarning(school);
                return (
                  <AppListCard
                    key={school.id}
                    title={school.school_name}
                    subtitle={school.school_identifier}
                    meta={formatDate(school.created_date)}
                    icon={Building2}
                    iconBgClass="bg-primary/10 text-primary"
                    statusText={warning ? warning.label : badge.label}
                    statusTone={
                      school.status === 'active' && !warning
                        ? 'success'
                        : school.status === 'suspended' || warning?.label === 'Expired'
                        ? 'error'
                        : 'warning'
                    }
                    to={`/superadmin/schools/${school.id}`}
                  />
                );
              })}
            </div>
          )}
          <Paginator
            total={paginatedSchools?.total || 0}
            page={schoolsPage}
            perPage={SCHOOLS_PER_PAGE}
            onPage={setSchoolsPage}
          />
        </div>
      )}

      {activeTab === 'ops' && (
        <div className="space-y-5">
          {/* Queue Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="card !p-3.5 text-center">
              <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{emailQueue.delivered}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Emails Sent</p>
            </div>
            <div className="card !p-3.5 text-center">
              <p className="text-xl font-bold text-foreground tabular-nums">{emailQueue.pending}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Queued</p>
            </div>
            <div className="card !p-3.5 text-center">
              <p className="text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">{emailQueue.retrying}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Retrying</p>
            </div>
            <div className="card !p-3.5 text-center">
              <p className="text-xl font-bold text-destructive tabular-nums">{emailQueue.failed}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Failed Emails</p>
            </div>
            <div className="card !p-3.5 text-center">
              <p className="text-xl font-bold text-foreground tabular-nums">{aiQueue.pending}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Pending AI Jobs</p>
            </div>
            <div className="card !p-3.5 text-center">
              <p className="text-xl font-bold text-destructive tabular-nums">{aiQueue.failed}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Failed AI Jobs</p>
            </div>
          </div>

          {/* Action Controls & Integrations */}
          <div className="card !p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Central Queue & Worker Controls</h3>
                <p className="text-xs text-muted-foreground">
                  Dispatch queued school broadcasts, retry backoffs, or run pending automated AI scans.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={handleProcessEmailQueue}
                  disabled={processingEmails}
                >
                  {processingEmails ? (
                    <RefreshCw className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4 mr-1.5" />
                  )}
                  Process All Queues
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleProcessAiJobs}
                  disabled={processingAiJobs}
                >
                  {processingAiJobs ? (
                    <RefreshCw className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : (
                    <Bot className="w-4 h-4 mr-1.5" />
                  )}
                  Process AI Jobs
                </Button>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-2.5 pt-2 border-t border-border">
              <div className="flex items-center gap-2 text-xs">
                {integrations.emailConfigured ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span className="text-muted-foreground">
                  Email Transport:{' '}
                  <strong className="text-foreground">
                    {integrations.emailConfigured ? String(integrations.emailProvider || 'configured').toUpperCase() : 'Not configured'}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                {integrations.geminiConfigured ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span className="text-muted-foreground">
                  Gemini AI Agent:{' '}
                  <strong className="text-foreground">{integrations.geminiConfigured ? 'Ready' : 'Key missing'}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                {integrations.supabaseServiceRole ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span className="text-muted-foreground">
                  Service Role:{' '}
                  <strong className="text-foreground">{integrations.supabaseServiceRole ? 'Connected' : 'Missing'}</strong>
                </span>
              </div>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Failing Email Schools */}
            <div className="space-y-2.5">
              <h2 className="section-title px-1">Schools with Email Issues</h2>
              {failingEmailSchools.length === 0 ? (
                <div className="card text-center py-8 text-xs text-muted-foreground">
                  All school email queues are healthy.
                </div>
              ) : (
                <div className="space-y-2">
                  {failingEmailSchools.map((item) => (
                    <AppListCard
                      key={item.school_id}
                      title={item.school_name}
                      subtitle={item.latestError || 'Delivery retry or failure logged'}
                      meta={`${item.school_identifier} · ${item.retryingCount} retrying`}
                      icon={Mail}
                      iconBgClass="bg-destructive/10 text-destructive"
                      statusText={`${item.failedCount} failed`}
                      statusTone={item.failedCount > 0 ? 'error' : 'warning'}
                      to={`/superadmin/schools/${item.school_id}`}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Recent System Errors */}
            <div className="space-y-2.5">
              <h2 className="section-title px-1">Recent Critical Logs</h2>
              {recentErrors.length === 0 ? (
                <div className="card text-center py-8 text-xs text-muted-foreground">
                  No recent errors or warnings in system logs.
                </div>
              ) : (
                <div className="space-y-2">
                  {recentErrors.map((errLog) => (
                    <AppListCard
                      key={errLog.id}
                      title={errLog.message}
                      subtitle={errLog.source || 'platform'}
                      meta={formatDate(errLog.created_date)}
                      icon={ShieldAlert}
                      iconBgClass={errLog.level === 'error' ? 'bg-destructive/10 text-destructive' : 'bg-amber-500/10 text-amber-600'}
                      statusText={errLog.level}
                      statusTone={errLog.level === 'error' ? 'error' : 'warning'}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'logins' && (
        <div className="space-y-2">
          {isLoading ? (
            <div className="space-y-2">{[...Array(4)].map((_, i) => <div key={i} className="h-16 rounded-2xl skeleton" />)}</div>
          ) : recentLogins.length === 0 ? (
            <div className="card text-center py-10 text-sm text-muted-foreground">No recent logins.</div>
          ) : (
            recentLogins.map((log) => (
              <AppListCard
                key={log.id}
                title={log.user_login_id}
                subtitle={log.user_role}
                meta={formatDate(log.login_time)}
                icon={LogIn}
                iconBgClass={log.login_status === 'success' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-destructive/10 text-destructive'}
                statusText={log.login_status}
                statusTone={log.login_status === 'success' ? 'success' : 'error'}
              />
            ))
          )}
        </div>
      )}

      {activeTab === 'activity' && (
        <div className="space-y-2">
          {isLoading ? (
            <div className="space-y-2">{[...Array(4)].map((_, i) => <div key={i} className="h-16 rounded-2xl skeleton" />)}</div>
          ) : recentActivity.length === 0 ? (
            <div className="card text-center py-10 text-sm text-muted-foreground">
              <Activity className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
              No recent platform activity.
            </div>
          ) : (
            recentActivity.map((log) => (
              <AppListCard
                key={log.id}
                title={log.description || log.action}
                subtitle={log.user_name || 'System'}
                meta={[log.school_identifier || 'Platform', formatDate(log.created_date)].filter(Boolean).join(' · ')}
                icon={TrendingUp}
                iconBgClass="bg-primary/10 text-primary"
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}
