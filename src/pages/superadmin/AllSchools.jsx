import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { PlusCircle, Eye, Pencil, ChevronLeft, ChevronRight, ArrowUpDown, Loader2, Building2 } from 'lucide-react';
import { getStatusBadge, getPlanLabel, getExpiryWarning, formatDate } from '@/lib/schoolAdminUtils';
import { getUsagePercentage, WARNING_STYLES } from '@/lib/subscriptionLimits';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import PageHeader from '@/components/shared/PageHeader';
import { AppSearchFilterBar, AppListCard } from '@/components/mobile';

const PAGE_SIZE = 10;

export default function AllSchools() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [sortField, setSortField] = useState('created_date');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(0);

  const debouncedSearch = useDebouncedValue(search, 350);
  useEffect(() => { setPage(0); }, [debouncedSearch]);

  const sortStr = sortDir === 'asc' ? sortField : '-' + sortField;

  // Server-side paginated school list — downloads only the current page.
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['superadmin-schools-paginated', page, PAGE_SIZE, debouncedSearch, sortStr],
    queryFn: async () => {
      const result = await superAdmin.entities.School.listPaginated({
        sort: sortStr,
        page: page + 1,
        per_page: PAGE_SIZE,
        search: debouncedSearch,
        search_fields: ['school_name', 'school_identifier', 'school_email'],
      });
      return {
        schools: result?.records || [],
        total: result?.total || 0,
      };
    },
    placeholderData: keepPreviousData,
  });

  const schools = data?.schools || [];
  const total = data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const toggleSort = (field) => {
    if (sortField === field) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('desc');
    }
    setPage(0);
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <PageHeader title="All Schools" subtitle={`${total} school${total !== 1 ? 's' : ''} on the platform`}
        actions={
          <button
            onClick={() => navigate('/superadmin/add-school')}
            className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 min-h-[42px] rounded-full text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <PlusCircle className="w-4 h-4" />
            Add School
          </button>
        }
      />

      <AppSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search by name, identifier, or email..."
      />

      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        {isLoading ? (
          <div className="text-center py-12"><div className="w-6 h-6 border-4 border-muted border-t-primary rounded-full animate-spin mx-auto" /></div>
        ) : schools.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-sm text-muted-foreground">No schools found.</p>
          </div>
        ) : (
          <div className="relative">
            {isFetching && (
              <div className="absolute top-2 right-2 z-10">
                <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
              </div>
            )}

            {/* Mobile card list */}
            <div className="md:hidden divide-y divide-border p-3 space-y-2.5">
              {schools.map((school) => {
                const badge = getStatusBadge(school.status);
                const warning = getExpiryWarning(school);
                const tone = school.status === 'active' ? 'success' : school.status === 'suspended' ? 'warning' : 'error';
                return (
                  <AppListCard
                    key={school.id}
                    icon={Building2}
                    iconBgClass="bg-primary/10 text-primary"
                    title={school.school_name}
                    subtitle={school.school_identifier}
                    meta={getPlanLabel(school.plan)}
                    statusText={warning ? warning.label : badge.label}
                    statusTone={warning ? 'warning' : tone}
                    rightMeta={formatDate(school.subscription_expiry_date)}
                    onClick={() => navigate(`/superadmin/schools/${school.id}`)}
                    actions={
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => navigate(`/superadmin/schools/${school.id}`)}
                          aria-label={`View ${school.school_name}`}
                          className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-muted transition-colors"
                        >
                          <Eye className="w-4 h-4 text-muted-foreground" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/superadmin/schools/${school.id}/edit`)}
                          aria-label={`Edit ${school.school_name}`}
                          className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-muted transition-colors"
                        >
                          <Pencil className="w-4 h-4 text-muted-foreground" />
                        </button>
                      </div>
                    }
                  />
                );
              })}
            </div>

            <div className="hidden md:block">
            <Table responsive className="border-0">
              <TableHeader>
                <TableRow className="text-left text-xs text-muted-foreground uppercase tracking-wider">
                  <SortableTh label="School" field="school_name" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="ID" field="school_identifier" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  <TableHead className="px-3 py-3 font-medium">Plan</TableHead>
                  <SortableTh label="Status" field="status" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  <TableHead className="px-3 py-3 font-medium text-center">Students</TableHead>
                  <TableHead className="px-3 py-3 font-medium text-center">Staff</TableHead>
                  <TableHead className="px-3 py-3 font-medium text-center">Parents</TableHead>
                  <TableHead className="px-3 py-3 font-medium text-center">Branches</TableHead>
                  <SortableTh label="Expiry" field="subscription_expiry_date" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="Created" field="created_date" sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  <TableHead className="px-3 py-3 font-medium text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-border">
                {schools.map((school) => {
                  const badge = getStatusBadge(school.status);
                  const warning = getExpiryWarning(school);
                  return (
                    <TableRow key={school.id} className="hover:bg-muted/30 transition-colors">
                      <TableCell data-label="School" className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center overflow-hidden flex-shrink-0">
                            {school.school_logo ? (
                              <img src={school.school_logo} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <span className="text-xs font-bold text-muted-foreground">{(school.school_name || '?')[0]}</span>
                            )}
                          </div>
                          <div className="min-w-0 text-left">
                            <p className="font-medium text-foreground truncate max-w-[160px]">{school.school_name}</p>
                            <p className="text-xs text-muted-foreground truncate max-w-[160px]">{school.school_email || '—'}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell data-label="ID" className="px-3 py-3"><span className="text-xs font-mono font-medium text-foreground">{school.school_identifier}</span></TableCell>
                      <TableCell data-label="Plan" className="px-3 py-3"><span className="text-xs text-muted-foreground">{getPlanLabel(school.plan)}</span></TableCell>
                      <TableCell data-label="Status" className="px-3 py-3"><span className={`text-xs px-2 py-1 rounded-full ${badge.bg} ${badge.text} font-medium`}>{badge.label}</span></TableCell>
                      <TableCell data-label="Students" className="px-3 py-3 text-center"><UsageCell schoolId={school.id} max={school.max_students} /></TableCell>
                      <TableCell data-label="Staff" className="px-3 py-3 text-center"><UsageCell schoolId={school.id} max={school.max_staff} type="staff" /></TableCell>
                      <TableCell data-label="Parents" className="px-3 py-3 text-center"><UsageCell schoolId={school.id} max={school.max_parents} type="parents" /></TableCell>
                      <TableCell data-label="Branches" className="px-3 py-3 text-center"><UsageCell schoolId={school.id} max={school.max_branches} type="branches" /></TableCell>
                      <TableCell data-label="Expiry" className="px-3 py-3">
                        {warning ? (
                          <span className={`text-xs px-2 py-1 rounded-full ${warning.bg} ${warning.text} font-medium`}>{warning.label}</span>
                        ) : (
                          <span className="text-xs text-muted-foreground">{formatDate(school.subscription_expiry_date)}</span>
                        )}
                      </TableCell>
                      <TableCell data-label="Created" className="px-3 py-3 text-xs text-muted-foreground">{formatDate(school.created_date)}</TableCell>
                      <TableCell data-label="Actions" className="px-3 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" onClick={() => navigate(`/superadmin/schools/${school.id}`)} aria-label={`View ${school.school_name}`} className="p-1.5 rounded-lg hover:bg-muted transition-colors" title="View">
                            <Eye className="w-4 h-4 text-muted-foreground" />
                          </button>
                          <button type="button" onClick={() => navigate(`/superadmin/schools/${school.id}/edit`)} aria-label={`Edit ${school.school_name}`} className="p-1.5 rounded-lg hover:bg-muted transition-colors" title="Edit">
                            <Pencil className="w-4 h-4 text-muted-foreground" />
                          </button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </div>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border">
            <p className="text-xs text-muted-foreground tabular-nums">Page {page + 1} of {totalPages}</p>
            <div className="flex gap-1.5">
              <button
                type="button"
                aria-label="Previous page"
                onClick={() => setPage(Math.max(0, page - 1))}
                disabled={page === 0}
                className="w-9 h-9 rounded-full border border-border flex items-center justify-center disabled:opacity-30 hover:bg-muted transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next page"
                onClick={() => setPage(Math.min(totalPages - 1, page + 1))}
                disabled={page >= totalPages - 1}
                className="w-9 h-9 rounded-full border border-border flex items-center justify-center disabled:opacity-30 hover:bg-muted transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function UsageCell({ schoolId, max, type = 'students' }) {
  const [hovered, setHovered] = useState(false);
  const { data } = useQuery({
    queryKey: ['superadmin-usage', schoolId, type],
    queryFn: async () => {
      const entityMap = { students: 'Student', staff: 'StaffMember', parents: 'Parent', branches: 'Branch' };
      const entity = superAdmin.entities[entityMap[type]];
      const records = await entity.filter({ school_id: schoolId }, undefined, 1000, 0);
      return records.length;
    },
    staleTime: 300000,
    enabled: hovered,
  });

  const current = data ?? 0;
  const limit = max ?? 0;
  const pct = getUsagePercentage(current, limit);

  let level = 'normal';
  if (pct >= 100) level = 'exceeded';
  else if (pct >= 90) level = 'critical';
  else if (pct >= 80) level = 'warning';

  const style = WARNING_STYLES[level];

  return (
    <span
      onMouseEnter={() => setHovered(true)}
      title={hovered ? undefined : 'Hover to load count'}
      className={`text-xs font-medium ${style.text} cursor-default`}
    >
      {data ?? '—'} / {max ?? '—'}
    </span>
  );
}

function SortableTh({ label, field, sortField, sortDir, onSort }) {
  return (
    <th className="px-3 py-3 font-medium">
      <button onClick={() => onSort(field)} className="flex items-center gap-1 hover:text-foreground transition-colors">
        {label}
        <ArrowUpDown className={`w-3 h-3 ${sortField === field ? 'text-primary' : 'text-muted-foreground/50'}`} />
      </button>
    </th>
  );
}