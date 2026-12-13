import React from 'react';
import { Building2, Lock, Loader2 } from 'lucide-react';
import { useBranches } from '@/hooks/useBranches';
import PageHeader from '@/components/shared/PageHeader';
import { AppListCard } from '@/components/mobile';

/**
 * Admin Branches page — READ ONLY.
 *
 * Branch management (create, edit, delete, configure sections) is a
 * Superadmin-only function.  School admins can view the configured
 * branches and their sections but cannot modify them.
 */
export default function Branches() {
  const { visibleBranches, isLoading } = useBranches();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 text-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Branches" subtitle={`${visibleBranches.length} branch${visibleBranches.length !== 1 ? 'es' : ''}`} />

      {/* Read-only notice */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20">
        <Lock className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
        <p className="text-xs sm:text-sm text-blue-700 dark:text-blue-400">
          Branch management is controlled by the Superadmin. Contact the platform administrator to add, edit, or remove branches or sections.
        </p>
      </div>

      {visibleBranches.length === 0 ? (
        <div className="p-12 text-center bg-card rounded-2xl border border-border">
          <Building2 className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No branches configured for this school.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {visibleBranches.map((branch) => {
            const contact = [branch.address, branch.email, branch.phone].filter(Boolean).join(' · ') || 'No contact info';
            const sectionsText = branch.sections?.length ? `Sections: ${branch.sections.join(', ')}` : null;
            return (
              <AppListCard
                key={branch.id}
                icon={Building2}
                iconBgClass="bg-primary/10 text-primary"
                title={branch.branch_name}
                subtitle={[branch.branch_identifier, contact, sectionsText].filter(Boolean).join(' · ')}
                statusText={branch.status === 'active' ? 'Active' : 'Inactive'}
                statusTone={branch.status === 'active' ? 'success' : 'warning'}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}