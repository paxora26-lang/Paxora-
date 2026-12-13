import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { getAllSmsCredits } from '@/lib/smsCreditClient';
import PageHeader from '@/components/shared/PageHeader';
import { Wallet, Send, Coins, History, Plus, Loader2 } from 'lucide-react';
import SmsCreditManager from '@/components/superadmin/SmsCreditManager';
import SmsTransactionHistory from '@/components/superadmin/SmsTransactionHistory';

// Superadmin → SMS Credit Management.  Lists every school with its current
// SMS balance, the connected SuperAgent, and total allocated/used.  The
// superadmin can allocate credit and view each school's transaction ledger.
export default function SmsCreditManagement() {
  const qc = useQueryClient();
  const [allocateSchool, setAllocateSchool] = useState(null);
  const [historySchool, setHistorySchool] = useState(null);

  const { data: schools = [], isLoading: loadingSchools } = useQuery({
    queryKey: ['sa-schools-all'],
    queryFn: async () => {
      const r = await superAdmin.entities.School.list('-created_date', 1000);
      return r || [];
    },
  });

  const { data: credits = [] } = useQuery({
    queryKey: ['sms-credits-all'],
    queryFn: () => getAllSmsCredits(),
  });

  const { data: aiConfigs = [] } = useQuery({
    queryKey: ['sa-aiconfigs-all'],
    queryFn: async () => {
      const r = await superAdmin.entities.SchoolAIConfig.list(undefined, 1000);
      return r || [];
    },
  });

  const creditBySchool = useMemo(() => {
    const m = new Map();
    for (const c of credits) m.set(c.school_id, c);
    return m;
  }, [credits]);

  const agentBySchool = useMemo(() => {
    const m = new Map();
    for (const a of aiConfigs) m.set(a.school_id, a);
    return m;
  }, [aiConfigs]);

  const totals = useMemo(() => {
    let allocated = 0, used = 0, balance = 0;
    for (const c of credits) {
      allocated += Number(c.total_allocated) || 0;
      used += Number(c.total_used) || 0;
      balance += Number(c.balance) || 0;
    }
    return { allocated, used, balance };
  }, [credits]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['sms-credits-all'] });
    qc.invalidateQueries({ queryKey: ['sa-schools-all'] });
  };

  const fmt = (n) => `₦${Number(n || 0).toLocaleString()}`;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <PageHeader title="SMS Credit Management" subtitle="Allocate and track SMS credit across all schools" />

      {/* Summary */}
      <div className="card-grid grid-cols-1 sm:grid-cols-3">
        <div className="stat-card">
          <div className="stat-card-icon bg-primary"><Wallet className="w-6 h-6" /></div>
          <div className="min-w-0">
            <p className="stat-card-label">Total Allocated</p>
            <p className="stat-card-value">{fmt(totals.allocated)}</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-card-icon bg-warning"><Send className="w-6 h-6" /></div>
          <div className="min-w-0">
            <p className="stat-card-label">Total Used</p>
            <p className="stat-card-value">{fmt(totals.used)}</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-card-icon bg-success"><Coins className="w-6 h-6" /></div>
          <div className="min-w-0">
            <p className="stat-card-label">Remaining Balance</p>
            <p className="stat-card-value">{fmt(totals.balance)}</p>
          </div>
        </div>
      </div>

      {/* Schools list & table */}
      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        {/* Mobile card list */}
        <div className="md:hidden">
          {loadingSchools ? (
            <div className="px-4 py-12 text-center text-sm text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
              Loading schools…
            </div>
          ) : schools.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-muted-foreground">
              No schools found.
            </div>
          ) : (
            <div className="p-3 space-y-3">
              {schools.map((s) => {
                const c = creditBySchool.get(s.id) || {};
                const a = agentBySchool.get(s.id);
                return (
                  <div key={s.id} className="rounded-2xl border border-border bg-background p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-foreground truncate">{s.school_name}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {s.school_identifier} · {a?.agent_enabled ? (a.agent_name || 'SuperAgent') : 'Not connected'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-base font-bold text-foreground tabular-nums">{fmt(c.balance)}</p>
                        <p className="text-[11px] text-muted-foreground">Balance</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs text-muted-foreground pt-2 border-t border-border">
                      <span className="tabular-nums">Allocated {fmt(c.total_allocated)} · Used {fmt(c.total_used)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setHistorySchool(s)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-full border border-border text-xs font-medium text-foreground hover:bg-muted transition-colors"
                      >
                        <History className="w-3.5 h-3.5" /> History
                      </button>
                      <button
                        onClick={() => setAllocateSchool(s)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-full bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" /> Allocate
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 font-medium whitespace-nowrap">School</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">SuperAgent</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Balance</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Allocated</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Used</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loadingSchools ? (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-sm text-muted-foreground">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
                    Loading schools…
                  </td>
                </tr>
              ) : schools.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-sm text-muted-foreground">
                    No schools found.
                  </td>
                </tr>
              ) : (
                schools.map((s) => {
                  const c = creditBySchool.get(s.id) || {};
                  const a = agentBySchool.get(s.id);
                  return (
                    <tr key={s.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground truncate max-w-[180px]">{s.school_name}</p>
                        <p className="text-xs text-muted-foreground font-mono mt-0.5">{s.school_identifier}</p>
                      </td>
                      <td className="px-4 py-3">
                        {a?.agent_enabled ? (
                          <span className="badge-success max-w-[140px] truncate inline-block">{a.agent_name || 'SuperAgent'}</span>
                        ) : (
                          <span className="badge-neutral">Not connected</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium whitespace-nowrap">{fmt(c.balance)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground whitespace-nowrap">{fmt(c.total_allocated)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground whitespace-nowrap">{fmt(c.total_used)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => setHistorySchool(s)}
                            className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-border text-muted-foreground hover:bg-muted transition-colors"
                            title="Transaction history"
                          >
                            <History className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setAllocateSchool(s)}
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors"
                            title="Allocate credit"
                          >
                            <Plus className="w-3.5 h-3.5" /> Allocate
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SmsCreditManager
        open={!!allocateSchool}
        onOpenChange={(o) => !o && setAllocateSchool(null)}
        school={allocateSchool}
        onAllocated={refresh}
      />
      <SmsTransactionHistory
        open={!!historySchool}
        onOpenChange={(o) => !o && setHistorySchool(null)}
        school={historySchool}
      />
    </div>
  );
}