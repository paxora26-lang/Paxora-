import React from 'react';
import { Building2, MapPin } from 'lucide-react';

/**
 * BranchOverview — dashboard card showing each active branch with its
 * student count and share-of-total progress bar.  Only rendered for
 * multi-branch schools (caller gates on branches.length > 0).
 *
 * @param {{ branches: object[], branchCounts: Record<string, number>, totalStudents: number }} props
 */
export default function BranchOverview({ branches, branchCounts, totalStudents }) {
  if (branches.length === 0) return null;

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-primary" />
          <h3 className="section-title text-sm">Branch Overview</h3>
        </div>
        <span className="text-xs text-muted-foreground">
          {branches.length} {branches.length === 1 ? 'branch' : 'branches'} · {totalStudents} students
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {branches.map((b) => {
          const count = branchCounts[b.id] || 0;
          const pct = totalStudents > 0 ? Math.round((count / totalStudents) * 100) : 0;
          return (
            <div key={b.id} className="rounded-xl border border-border bg-muted/30 p-4 flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">{b.branch_name}</p>
                  {b.address ? (
                    <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{b.address}</span>
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground mt-0.5">{b.branch_identifier}</p>
                  )}
                </div>
                <span className="text-[10px] font-mono font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded shrink-0">
                  {b.branch_identifier}
                </span>
              </div>

              <div className="flex items-baseline gap-1.5 mt-3">
                <span className="text-2xl font-bold text-foreground tabular-nums">{count}</span>
                <span className="text-xs text-muted-foreground">students</span>
              </div>

              <div className="mt-3">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-muted-foreground uppercase tracking-wide">Share of total</span>
                  <span className="text-[10px] font-medium text-foreground tabular-nums">{pct}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}