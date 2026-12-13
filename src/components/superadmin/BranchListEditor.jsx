import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Plus, Trash2, Building2 } from 'lucide-react';

/**
 * Reusable branch list editor for the Superadmin panel.
 *
 * Each branch has:
 *   - branch_name: display name
 *   - branch_identifier: short code (e.g. LAGOS)
 *   - id: (optional) existing DB id — present when editing, absent for new branches
 *
 * Section letters (A, B, C) are NOT configured here — they come from each
 * Class's section_letter field in the school portal.
 *
 * Props:
 *   branches: array of branch objects
 *   onChange: (branches) => void
 *   maxBranches: number (optional limit)
 *   readOnly: boolean (optional — for admin view)
 *   schoolIdentifier: string (optional — for admission number preview)
 */
export default function BranchListEditor({ branches, onChange, maxBranches = undefined, readOnly = false, schoolIdentifier = '' }) {
  const addBranch = () => {
    if (maxBranches && branches.length >= maxBranches) return;
    onChange([...branches, { branch_name: '', branch_identifier: '', _isNew: true }]);
  };

  const updateBranch = (index, field, value) => {
    const next = [...branches];
    next[index] = { ...next[index], [field]: value };
    onChange(next);
  };

  const removeBranch = (index) => {
    onChange(branches.filter((_, i) => i !== index));
  };

  const atLimit = maxBranches && branches.length >= maxBranches;

  return (
    <div className="space-y-3">
      {branches.length === 0 && !readOnly && (
        <p className="text-sm text-muted-foreground italic">No branches configured yet. Click "Add Branch" to create one.</p>
      )}

      {branches.map((branch, i) => (
        <div key={i} className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary shrink-0" />
            <span className="text-sm font-medium text-foreground">
              {branch.id ? 'Existing Branch' : 'New Branch'} {i + 1}
            </span>
            {!readOnly && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 ml-auto text-destructive"
                onClick={() => removeBranch(i)}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Branch Name *</Label>
              <Input
                placeholder="e.g. Lagos Campus"
                value={branch.branch_name || ''}
                onChange={e => updateBranch(i, 'branch_name', e.target.value)}
                readOnly={readOnly}
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Branch Identifier *</Label>
              <Input
                placeholder="e.g. LAGOS"
                value={branch.branch_identifier || ''}
                onChange={e => updateBranch(i, 'branch_identifier', e.target.value.toUpperCase())}
                readOnly={readOnly}
                className="h-9 uppercase font-mono"
                style={{ textTransform: 'uppercase' }}
              />
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Admission numbers: {(schoolIdentifier || 'XXX').toUpperCase()}{branch.branch_identifier || ''}/01/2025
            — section letters (A, B, C) come from each Class, not the branch.
          </p>
        </div>
      ))}

      {!readOnly && (
        <Button type="button" variant="outline" size="sm" onClick={addBranch} disabled={atLimit}>
          <Plus className="w-4 h-4 mr-1" /> Add Branch
          {atLimit && <span className="text-xs text-muted-foreground ml-1">(max {maxBranches})</span>}
        </Button>
      )}
    </div>
  );
}