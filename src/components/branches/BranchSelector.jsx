import React from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useBranches } from '@/hooks/useBranches';

/**
 * Reusable Branch selector dropdown.
 *
 * Renders nothing when the school has not enabled multi-branch — callers
 * can freely drop it into any form and it simply disappears for single-campus schools.
 *
 * Props:
 *  - value: current branch_id
 *  - onChange: (branchId) => void
 *  - label: optional label override (default "Branch")
 *  - required: boolean
 *  - className: extra classes for the wrapper
 *  - filterActiveOnly: when true (default) only show active branches
 */
export default function BranchSelector({
  value,
  onChange,
  label = 'Branch',
  required = false,
  className = '',
  filterActiveOnly = true,
}) {
  const { hasBranches, activeBranches, visibleBranches, isLoading } = useBranches();

  if (!hasBranches) return null;

  const options = filterActiveOnly ? activeBranches : visibleBranches;

  return (
    <div className={`space-y-2 ${className}`}>
      <Label>
        {label}{required && <span className="text-destructive ml-0.5">*</span>}
      </Label>
      <Select
        value={value || ''}
        onValueChange={onChange}
        disabled={isLoading || options.length === 0}
      >
        <SelectTrigger>
          <SelectValue placeholder={isLoading ? 'Loading...' : options.length === 0 ? 'No branches yet' : 'Select branch'} />
        </SelectTrigger>
        <SelectContent>
          {options.map((b) => (
            <SelectItem key={b.id} value={b.id}>
              {b.branch_name} <span className="text-muted-foreground text-xs ml-1">({b.branch_identifier})</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}