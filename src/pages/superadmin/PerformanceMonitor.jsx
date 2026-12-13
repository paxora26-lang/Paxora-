import React, { useState, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Gauge, Play, RefreshCw, Clock, CheckCircle, XCircle, AlertTriangle, Activity, TrendingUp, Zap, Loader2 } from 'lucide-react';
import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import LoadTestPanel from '@/components/superadmin/LoadTestPanel';
import PageHeader from '@/components/shared/PageHeader';

// ── Speed tier helpers ─────────────────────────────────────────────
function getSpeedTier(ms) {
  if (ms < 500) return { label: 'Fast', color: 'text-emerald-600', bg: 'bg-emerald-50', border: 'border-emerald-200', dot: 'bg-emerald-500' };
  if (ms < 1500) return { label: 'Moderate', color: 'text-amber-600', bg: 'bg-amber-50', border: 'border-amber-200', dot: 'bg-amber-500' };
  return { label: 'Slow', color: 'text-red-600', bg: 'bg-red-50', border: 'border-red-200', dot: 'bg-red-500' };
}

// ── Entities to benchmark ───────────────────────────────────────────
const BENCHMARK_ENTITIES = [
  { name: 'School', label: 'Schools', limit: 500 },
  { name: 'SchoolUser', label: 'School Users', limit: 100 },
  { name: 'Student', label: 'Students', limit: 100 },
  { name: 'StaffMember', label: 'Staff', limit: 100 },
  { name: 'Class', label: 'Classes', limit: 100 },
  { name: 'Parent', label: 'Parents', limit: 100 },
  { name: 'SchoolAIConfig', label: 'AI Configs', limit: 100 },
  { name: 'LoginLog', label: 'Login Logs', limit: 50 },
];

function StatCard({ icon: Icon, label, value, sublabel, color = 'text-primary' }) {
  return (
    <Card>
      <CardContent className="pt-5 pb-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
            <p className="text-2xl font-bold text-foreground mt-1">{value}</p>
            {sublabel && <p className="text-xs text-muted-foreground mt-0.5">{sublabel}</p>}
          </div>
          <div className={`w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center ${color}`}>
            <Icon className="w-5 h-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function BenchmarkRow({ result }) {
  if (!result) return null;
  const tier = getSpeedTier(result.ms);
  return (
    <div className={`flex items-center gap-3 px-4 py-3 rounded-lg border ${tier.border} ${tier.bg}`}>
      <div className={`w-2.5 h-2.5 rounded-full ${tier.dot} shrink-0`} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground">{result.label}</p>
        <p className="text-xs text-muted-foreground">{result.count} records</p>
      </div>
      <div className="text-right">
        <p className={`text-sm font-bold ${tier.color}`}>{result.ms < 1 ? '<1' : Math.round(result.ms)} ms</p>
        <Badge variant="outline" className={`text-[10px] ${tier.color} ${tier.border}`}>{tier.label}</Badge>
      </div>
    </div>
  );
}

export default function PerformanceMonitor() {
  const [benchmarks, setBenchmarks] = useState([]);
  const [testing, setTesting] = useState(false);
  const [lastRun, setLastRun] = useState(null);

  // ── Login log stats ──────────────────────────────────────────────
  const { data: loginLogs, isLoading: logLoading, refetch: refetchLogs } = useQuery({
    queryKey: ['perf-login-logs'],
    queryFn: () => superAdmin.entities.LoginLog.filter({}, '-login_time', 100),
    staleTime: 60_000,
  });

  // ── System error stats ──────────────────────────────────────────
  const { data: errorLogs, isLoading: errLoading, refetch: refetchErrors } = useQuery({
    queryKey: ['perf-system-errors'],
    queryFn: () => superAdmin.entities.SystemLog.filter({ level: 'error' }, '-created_date', 50),
    staleTime: 60_000,
  });

  // ── School stats ─────────────────────────────────────────────────
  const { data: schools, isLoading: schoolsLoading, refetch: refetchSchools } = useQuery({
    queryKey: ['perf-schools'],
    queryFn: () => superAdmin.entities.School.list('-created_date', 1000),
    staleTime: 60_000,
  });

  const runBenchmark = useCallback(async () => {
    setTesting(true);
    setBenchmarks([]);
    const results = [];

    for (const entity of BENCHMARK_ENTITIES) {
      const start = performance.now();
      try {
        const records = await superAdmin.entities[entity.name].filter({}, '-created_date', entity.limit);
        const elapsed = performance.now() - start;
        const result = {
          label: entity.label,
          name: entity.name,
          ms: elapsed,
          count: Array.isArray(records) ? records.length : 0,
          error: null,
        };
        results.push(result);
        setBenchmarks([...results]);
      } catch (err) {
        const elapsed = performance.now() - start;
        const result = {
          label: entity.label,
          name: entity.name,
          ms: elapsed,
          count: 0,
          error: err.message,
        };
        results.push(result);
        setBenchmarks([...results]);
      }
    }

    setTesting(false);
    setLastRun(new Date());
  }, []);

  const refreshAll = () => {
    refetchLogs();
    refetchErrors();
    refetchSchools();
  };

  // ── Computed stats ───────────────────────────────────────────────
  const successCount = (loginLogs || []).filter(l => l.login_status === 'success').length;
  const failCount = (loginLogs || []).filter(l => l.login_status === 'failed').length;
  const successRate = (successCount + failCount) > 0 ? Math.round((successCount / (successCount + failCount)) * 100) : 0;
  const activeSchools = (schools || []).filter(s => s.status === 'active').length;
  const suspendedSchools = (schools || []).filter(s => s.status === 'suspended').length;

  const avgMs = benchmarks.length > 0
    ? Math.round(benchmarks.reduce((sum, b) => sum + b.ms, 0) / benchmarks.length)
    : null;
  const slowCount = benchmarks.filter(b => b.ms >= 1500).length;
  const fastest = benchmarks.length > 0 ? benchmarks.reduce((min, b) => b.ms < min.ms ? b : min) : null;
  const slowest = benchmarks.length > 0 ? benchmarks.reduce((max, b) => b.ms > max.ms ? b : max) : null;

  const chartData = benchmarks.map(b => ({ name: b.label, ms: Math.round(b.ms) }));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PageHeader
          title="Performance Monitor"
          subtitle="Live data retrieval speeds and portal health metrics"
        />
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={refreshAll} disabled={logLoading || errLoading || schoolsLoading}>
            <RefreshCw className="w-4 h-4 mr-1.5" />
            Refresh Stats
          </Button>
          <Button size="sm" onClick={runBenchmark} disabled={testing} className="rounded-full min-h-[38px] px-4">
            {testing ? (
              <>
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                Testing...
              </>
            ) : (
              <>
                <Play className="w-4 h-4 mr-1.5" />
                Run Speed Test
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Top stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={avgMs !== null ? Zap : Clock}
          label="Avg Response"
          value={avgMs !== null ? `${avgMs} ms` : '—'}
          sublabel={avgMs !== null ? `${benchmarks.length} endpoints tested` : 'Run a speed test'}
          color={avgMs !== null && avgMs < 500 ? 'text-emerald-600' : avgMs !== null && avgMs < 1500 ? 'text-amber-600' : 'text-primary'}
        />
        <StatCard
          icon={CheckCircle}
          label="Login Success"
          value={`${successRate}%`}
          sublabel={`${successCount} of ${successCount + failCount} recent`}
          color="text-emerald-600"
        />
        <StatCard
          icon={AlertTriangle}
          label="System Errors"
          value={(errorLogs || []).length}
          sublabel="Recent error logs"
          color={(errorLogs || []).length > 5 ? 'text-red-600' : 'text-amber-600'}
        />
        <StatCard
          icon={TrendingUp}
          label="Active Schools"
          value={activeSchools}
          sublabel={suspendedSchools > 0 ? `${suspendedSchools} suspended` : 'All active'}
          color="text-primary"
        />
      </div>

      {/* Benchmark results */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Activity className="w-4 h-4" />
                Data Retrieval Speed Test
              </CardTitle>
              <CardDescription className="mt-1">
                {lastRun ? (
                  <>Last run: {lastRun.toLocaleTimeString()} · {benchmarks.length} endpoints</>
                ) : (
                  <>Click "Run Speed Test" to measure live data retrieval times</>
                )}
              </CardDescription>
            </div>
            {slowCount > 0 && (
              <Badge variant="outline" className="text-red-600 border-red-200 bg-red-50">
                {slowCount} slow endpoint{slowCount > 1 ? 's' : ''}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {benchmarks.length === 0 && !testing ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-3">
                <Gauge className="w-6 h-6 text-muted-foreground" />
              </div>
              <p className="text-sm font-medium text-foreground">No speed tests run yet</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                Run a speed test to measure how fast each entity query responds. This helps identify slow data retrieval areas.
              </p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              {benchmarks.map((b, i) => (
                <BenchmarkRow key={i} result={b} />
              ))}
              {testing && (
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-dashed border-border bg-muted/30">
                  <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />
                  <p className="text-sm text-muted-foreground">Testing next endpoint...</p>
                </div>
              )}
            </div>
          )}

          {/* Chart */}
          {chartData.length > 0 && (
            <div className="mt-6 pt-4 border-t border-border">
              <p className="text-sm font-medium text-foreground mb-3">Response Time Chart</p>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-25} textAnchor="end" height={60} stroke="hsl(var(--muted-foreground))" />
                  <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip
                    contentStyle={{
                      background: 'hsl(var(--card))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="ms" name="Response (ms)" radius={[4, 4, 0, 0]}>
                    {chartData.map((entry, i) => (
                      <Cell key={i} fill={
                        entry.ms < 500 ? '#10b981' : entry.ms < 1500 ? '#f59e0b' : '#ef4444'
                      } />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Fastest / Slowest summary */}
          {benchmarks.length >= 2 && (
            <div className="mt-4 grid sm:grid-cols-2 gap-3">
              {fastest && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200">
                  <CheckCircle className="w-4 h-4 text-emerald-600" />
                  <span className="text-xs text-muted-foreground">Fastest:</span>
                  <span className="text-sm font-medium text-foreground">{fastest.label}</span>
                  <span className="text-xs font-bold text-emerald-600 ml-auto">{Math.round(fastest.ms)} ms</span>
                </div>
              )}
              {slowest && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200">
                  <XCircle className="w-4 h-4 text-red-600" />
                  <span className="text-xs text-muted-foreground">Slowest:</span>
                  <span className="text-sm font-medium text-foreground">{slowest.label}</span>
                  <span className="text-xs font-bold text-red-600 ml-auto">{Math.round(slowest.ms)} ms</span>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Concurrency load test */}
      <LoadTestPanel />

      {/* Recent login activity */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="w-4 h-4" />
            Recent Login Activity
          </CardTitle>
          <CardDescription>Last {loginLogs?.length || 0} login attempts across all portals</CardDescription>
        </CardHeader>
        <CardContent>
          {logLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Loading...</div>
          ) : (loginLogs || []).length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">No login records found</div>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {(loginLogs || []).slice(0, 20).map((log, i) => (
                <div key={log.id || i} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted/50 transition-colors">
                  {log.login_status === 'success' ? (
                    <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{log.user_login_id || 'Unknown'}</p>
                    <p className="text-xs text-muted-foreground">
                      {log.user_role || '—'} · {log.login_time ? new Date(log.login_time).toLocaleString() : '—'}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[10px] shrink-0">
                    {log.login_status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}