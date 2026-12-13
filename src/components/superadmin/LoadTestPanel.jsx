import React, { useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Gauge, Play, Loader2, CheckCircle, XCircle, Server, Layers } from 'lucide-react';
import { appParams } from '@/lib/app-params';
import { SUPABASE_URL } from '@/lib/supabaseClientConfig';
import { getAuthHeaders } from '@/lib/supabaseClient';
import { apiFetch } from '@/lib/apiClient';
import { ENTITY_TABLE_MAP } from '@/lib/supabaseClientRead';

function getPlatformAdminId() {
  try {
    const raw = localStorage.getItem('platform_admin_session');
    if (raw) return JSON.parse(raw)?.id || null;
  } catch { /* ignore */ }
  return null;
}

function latencyTier(ms) {
  if (ms < 300) return { label: 'Excellent', color: 'text-emerald-600', bg: 'bg-emerald-50', border: 'border-emerald-200' };
  if (ms < 800) return { label: 'Good', color: 'text-amber-600', bg: 'bg-amber-50', border: 'border-amber-200' };
  return { label: 'Needs Attention', color: 'text-red-600', bg: 'bg-red-50', border: 'border-red-200' };
}

export default function LoadTestPanel() {
  const [config, setConfig] = useState({
    concurrent_schools: 1000,
    requests_per_school: 8,
    entity: 'Student',
    limit: 20,
    profile: 'mixed',
  });
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const runTest = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      if (!appParams.appId) {
        const requested = Math.max(1, (config.concurrent_schools || 1) * (config.requests_per_school || 1));
        const total = Math.min(requested, 200);
        const waveSize = 20;
        const waves = Math.ceil(total / waveSize);
        const entities = config.profile === 'mixed'
          ? ['Student', 'Attendance', 'Score', 'Class']
          : [config.entity || 'Student'];
        const latencies = [];
        const errorCounts = {};
        let successful = 0;
        let failed = 0;
        const started = performance.now();

        const authHeaders = await getAuthHeaders();

        for (let w = 0; w < waves; w++) {
          const batchCount = Math.min(waveSize, total - w * waveSize);
          await Promise.all(Array.from({ length: batchCount }, async (_, idx) => {
            const entity = entities[(w * waveSize + idx) % entities.length];
            const table = ENTITY_TABLE_MAP[entity] || 'student';
            const t0 = performance.now();
            try {
              let ok = false;
              let status = 200;
              if (config.profile === 'api') {
                await apiFetch('/api/admin/superadmin/overview');
                ok = true;
              } else {
                const resp = await fetch(
                  `${SUPABASE_URL}/rest/v1/${table}?select=id&limit=${Math.max(1, config.limit || 20)}`,
                  { headers: authHeaders }
                );
                ok = resp.ok;
                status = resp.status;
              }
              const dt = Math.round(performance.now() - t0);
              latencies.push(dt);
              if (ok) {
                successful++;
              } else {
                failed++;
                const key = `HTTP ${status}`;
                errorCounts[key] = (errorCounts[key] || 0) + 1;
              }
            } catch (err) {
              latencies.push(Math.round(performance.now() - t0));
              failed++;
              const key = err?.message || 'Network error';
              errorCounts[key] = (errorCounts[key] || 0) + 1;
            }
          }));
        }

        const durationMs = Math.max(1, Math.round(performance.now() - started));
        const sorted = [...latencies].sort((a, b) => a - b);
        const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] || 0;
        const avg = sorted.length ? Math.round(sorted.reduce((s, v) => s + v, 0) / sorted.length) : 0;

        setResult({
          latency_ms: {
            min: sorted[0] || 0,
            avg,
            p50: pct(0.5),
            p95: pct(0.95),
            p99: pct(0.99),
            max: sorted[sorted.length - 1] || 0,
          },
          throughput_rps: Math.round((total / (durationMs / 1000)) * 10) / 10,
          total_requests: total,
          successful,
          failed,
          duration_ms: durationMs,
          waves,
          wave_size: waveSize,
          read_replica_used: false,
          target: { entity: config.profile === 'mixed' ? 'Mixed (4 entities)' : config.entity },
          errors: Object.entries(errorCounts).map(([errMsg, count]) => ({ error: errMsg, count })),
        });
        return;
      }

      const session_user_id = getPlatformAdminId();
      const resp = await base44.functions.invoke('loadTest', { ...config, session_user_id });
      const data = resp?.data || resp;
      if (data?.error) {
        setError(data.error);
      } else {
        setResult(data);
      }
    } catch (err) {
      setError(err?.message || 'Load test failed');
    } finally {
      setRunning(false);
    }
  };

  const p95Tier = result ? latencyTier(result.latency_ms.p95) : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-primary" />
          Concurrency Load Test
        </CardTitle>
        <CardDescription>
          Simulate parallel reads across many schools to validate the Supabase read path under load
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Presets */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Presets:</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={running}
            onClick={() => setConfig({ concurrent_schools: 1000, requests_per_school: 8, entity: 'Student', limit: 20, profile: 'mixed' })}
          >
            1,000 schools · mixed
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={running}
            onClick={() => setConfig({ concurrent_schools: 500, requests_per_school: 6, entity: 'Student', limit: 20, profile: 'mixed' })}
          >
            500 schools · mixed
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={running}
            onClick={() => setConfig({ concurrent_schools: 100, requests_per_school: 4, entity: 'Student', limit: 20, profile: 'single' })}
          >
            Quick check · 100
          </Button>
        </div>

        {/* Config controls */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Concurrent Schools</Label>
            <Input
              type="number"
              min={1}
              max={1000}
              value={config.concurrent_schools}
              onChange={e => setConfig(p => ({ ...p, concurrent_schools: Number(e.target.value) || 1 }))}
              disabled={running}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Requests / School</Label>
            <Input
              type="number"
              min={1}
              max={100}
              value={config.requests_per_school}
              onChange={e => setConfig(p => ({ ...p, requests_per_school: Number(e.target.value) || 1 }))}
              disabled={running}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Profile</Label>
            <Select
              value={config.profile}
              onValueChange={v => setConfig(p => ({ ...p, profile: v }))}
              disabled={running}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="mixed">Mixed (Student Dashboard)</SelectItem>
                <SelectItem value="single">Single Entity</SelectItem>
                <SelectItem value="api">Server Overview API</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{config.profile === 'mixed' ? 'Entities (mixed)' : 'Entity'}</Label>
            {config.profile === 'single' ? (
              <Select
                value={config.entity}
                onValueChange={v => setConfig(p => ({ ...p, entity: v }))}
                disabled={running}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Student">Students</SelectItem>
                  <SelectItem value="StaffMember">Staff</SelectItem>
                  <SelectItem value="Attendance">Attendance</SelectItem>
                  <SelectItem value="Score">Scores</SelectItem>
                  <SelectItem value="Payment">Payments</SelectItem>
                  <SelectItem value="Class">Classes</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Input
                value="Student + Attendance + Score + Class"
                disabled
                className="text-xs"
              />
            )}
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Page Size</Label>
            <Input
              type="number"
              min={1}
              max={100}
              value={config.limit}
              onChange={e => setConfig(p => ({ ...p, limit: Number(e.target.value) || 1 }))}
              disabled={running}
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button onClick={runTest} disabled={running}>
            {running ? (
              <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Running Test...</>
            ) : (
              <><Play className="w-4 h-4 mr-1.5" /> Run Load Test</>
            )}
          </Button>
          <span className="text-xs text-muted-foreground">
            Total requests: <span className="font-medium text-foreground">{config.concurrent_schools * config.requests_per_school}</span>
          </span>
        </div>

        {error && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            <XCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Results */}
        {result && (
          <div className="space-y-4 pt-2 border-t border-border">
            {/* Summary row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className={`rounded-lg border p-3 ${p95Tier.bg} ${p95Tier.border}`}>
                <p className="text-xs text-muted-foreground">P95 Latency</p>
                <p className={`text-xl font-bold ${p95Tier.color}`}>{result.latency_ms.p95} ms</p>
                <Badge variant="outline" className={`text-[10px] mt-1 ${p95Tier.color} ${p95Tier.border}`}>{p95Tier.label}</Badge>
              </div>
              <div className="rounded-lg border p-3 bg-muted/30 border-border">
                <p className="text-xs text-muted-foreground">P50 Latency</p>
                <p className="text-xl font-bold text-foreground">{result.latency_ms.p50} ms</p>
                <p className="text-[10px] text-muted-foreground mt-1">Median</p>
              </div>
              <div className="rounded-lg border p-3 bg-muted/30 border-border">
                <p className="text-xs text-muted-foreground">Throughput</p>
                <p className="text-xl font-bold text-foreground">{result.throughput_rps} <span className="text-sm font-normal">rps</span></p>
                <p className="text-[10px] text-muted-foreground mt-1">Requests / second</p>
              </div>
              <div className="rounded-lg border p-3 bg-muted/30 border-border">
                <p className="text-xs text-muted-foreground">Success Rate</p>
                <p className="text-xl font-bold text-foreground">
                  {result.total_requests > 0 ? Math.round((result.successful / result.total_requests) * 100) : 0}%
                </p>
                <p className="text-[10px] text-muted-foreground mt-1">{result.successful}/{result.total_requests} ok</p>
              </div>
            </div>

            {/* Detail row */}
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-border p-3 space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5" /> Latency Breakdown
                </p>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Min</span><span className="font-medium">{result.latency_ms.min} ms</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Avg</span><span className="font-medium">{result.latency_ms.avg} ms</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">P99</span><span className="font-medium">{result.latency_ms.p99} ms</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Max</span><span className="font-medium">{result.latency_ms.max} ms</span></div>
              </div>
              <div className="rounded-lg border border-border p-3 space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5" /> Test Details
                </p>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Duration</span><span className="font-medium">{result.duration_ms} ms</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Waves</span><span className="font-medium">{result.waves} × {result.wave_size}</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Failed</span><span className="font-medium">{result.failed}</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Read Replica</span>
                  <span className="font-medium">{result.read_replica_used ? <CheckCircle className="w-3.5 h-3.5 text-emerald-600 inline" /> : 'No'}</span>
                </div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Entity</span><span className="font-medium">{result.target?.entity}</span></div>
              </div>
            </div>

            {/* Errors */}
            {result.errors?.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3">
                <p className="text-xs font-medium text-red-700 mb-1.5">Error Breakdown</p>
                <div className="space-y-1">
                  {result.errors.map((e, i) => (
                    <div key={i} className="flex justify-between text-xs text-red-600">
                      <span>{e.error}</span><span className="font-medium">{e.count}x</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}