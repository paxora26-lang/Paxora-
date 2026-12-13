import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { callAI } from '@/lib/superAdminAI';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { supabaseCount } from '@/lib/supabaseClientRead';
import { RefreshCw, Sparkles, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import AISchoolStatusCard from '@/components/superadmin/AISchoolStatusCard';
import PageHeader from '@/components/shared/PageHeader';
import Paginator from '@/components/ui/Pagination';
import { AppSearchFilterBar } from '@/components/mobile';

const PER_PAGE = 24;

export default function AIManagement() {
  const queryClient = useQueryClient();
  const [acting, setActing] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const debouncedSearch = useDebouncedValue(search, 300);
  useEffect(() => { setPage(1); }, [debouncedSearch]);

  const { data: pagedSchools, isLoading } = useQuery({
    queryKey: ['ai-management-schools', page, debouncedSearch],
    queryFn: async () => {
      const paged = await superAdmin.entities.School.listPaginated({
        sort: '-created_date',
        page,
        perPage: PER_PAGE,
        search: debouncedSearch,
        searchFields: ['school_name', 'school_identifier'],
      });
      const schoolIds = paged.records.map((s) => s.id).filter(Boolean);
      let configs = [];
      let statuses = [];
      if (schoolIds.length > 0) {
        [configs, statuses] = await Promise.all([
          superAdmin.entities.SchoolAIConfig.filter({ school_id: { $in: schoolIds } }),
          superAdmin.entities.SchoolAIStatus.filter({ school_id: { $in: schoolIds } }),
        ]);
      }
      return {
        total: paged.total,
        items: paged.records.map((s) => ({
          school: s,
          config: configs.find((c) => c.school_id === s.id || c.school_identifier === s.school_identifier),
          status: statuses.find((st) => st.school_id === s.id || st.school_identifier === s.school_identifier),
        })),
      };
    },
    staleTime: 30000,
    placeholderData: keepPreviousData,
  });

  const { data: counts = { total: 0, planB: 0, aiEnabled: 0, initialized: 0 } } = useQuery({
    queryKey: ['ai-management-counts'],
    queryFn: async () => {
      const [total, planB, aiEnabled, initialized] = await Promise.all([
        supabaseCount('School'),
        supabaseCount('School', { filter: { plan: 'plan_b' } }),
        supabaseCount('SchoolAIConfig', { filter: { ai_enabled: true } }),
        supabaseCount('SchoolAIConfig'),
      ]);
      return { total, planB, aiEnabled, initialized };
    },
    staleTime: 30000,
  });

  const schools = pagedSchools?.items || [];
  const totalSchools = pagedSchools?.total ?? 0;

  const handleAIAction = async (schoolId, action, extra = {}) => {
    setActing(schoolId);
    try {
      await callAI(action, { school_id: schoolId, ...extra });
      queryClient.invalidateQueries({ queryKey: ['ai-management-schools'] });
      queryClient.invalidateQueries({ queryKey: ['ai-management-counts'] });
      toast.success('AI action completed');
    } catch (err) {
      toast.error(err?.message || 'Action failed');
    } finally {
      setActing(null);
    }
  };

  const initAll = async () => {
    const uninitialized = schools.filter((s) => !s.config);
    if (uninitialized.length === 0) {
      toast.info('All schools on this page already have AI configuration');
      return;
    }
    setActing('init-all');
    let ok = 0, fail = 0;
    for (const s of uninitialized) {
      try {
        await callAI('init_school', {
          school_id: s.school.id,
          school_identifier: s.school.school_identifier,
          school_name: s.school.school_name,
          plan: s.school.plan,
        });
        ok++;
      } catch {
        fail++;
      }
    }
    queryClient.invalidateQueries({ queryKey: ['ai-management-schools'] });
    queryClient.invalidateQueries({ queryKey: ['ai-management-counts'] });
    toast.success(`Initialized ${ok} school(s)${fail > 0 ? `, ${fail} failed` : ''}`);
    setActing(null);
  };

  const uninitializedCount = Math.max(0, counts.total - counts.initialized);
  const pageUninitializedCount = schools.filter((s) => !s.config).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <PageHeader
        title="AI Management"
        subtitle="Monitor and control AI agents across all schools"
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                queryClient.invalidateQueries({ queryKey: ['ai-management-schools'] });
                queryClient.invalidateQueries({ queryKey: ['ai-management-counts'] });
              }}
            >
              <RefreshCw className="w-4 h-4" /> Refresh
            </Button>
            {pageUninitializedCount > 0 && (
              <Button size="sm" onClick={initAll} disabled={acting === 'init-all'}>
                {acting === 'init-all' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                Initialize Page ({pageUninitializedCount})
              </Button>
            )}
          </div>
        }
      />

      {/* Summary stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-3">
          <p className="text-2xl font-bold text-foreground tabular-nums">{counts.total}</p>
          <p className="text-xs text-muted-foreground">Total Schools</p>
        </Card>
        <Card className="p-3">
          <p className="text-2xl font-bold text-emerald-600 tabular-nums">{counts.planB}</p>
          <p className="text-xs text-muted-foreground">Plan B (AI Eligible)</p>
        </Card>
        <Card className="p-3">
          <p className="text-2xl font-bold text-primary tabular-nums">{counts.aiEnabled}</p>
          <p className="text-xs text-muted-foreground">AI Enabled</p>
        </Card>
        <Card className="p-3">
          <p className="text-2xl font-bold text-amber-600 tabular-nums">{uninitializedCount}</p>
          <p className="text-xs text-muted-foreground">Not Initialized</p>
        </Card>
      </div>

      <AppSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search schools by name or identifier..."
      />

      {uninitializedCount > 0 && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-700 dark:text-amber-400">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <p className="text-sm">{uninitializedCount} school(s) across the platform don't have AI configuration yet.</p>
        </div>
      )}

      {/* School grid */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <RefreshCw className="w-6 h-6 text-muted-foreground animate-spin" />
        </div>
      ) : schools.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-12">No schools found.</p>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {schools.map(({ school, config, status }) => (
              <div key={school.id} className="space-y-2">
                <Link to={`/superadmin/ai/${school.id}`} className="block hover:opacity-80 transition-opacity">
                  <AISchoolStatusCard
                    school={school}
                    config={config}
                    status={status}
                    onAction={handleAIAction}
                    acting={acting}
                  />
                </Link>
              </div>
            ))}
          </div>
          <Paginator total={totalSchools} page={page} perPage={PER_PAGE} onPage={setPage} />
        </>
      )}
    </div>
  );
}