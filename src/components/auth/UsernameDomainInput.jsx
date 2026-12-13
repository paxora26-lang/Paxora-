import React from 'react';
import { Label } from '@/components/ui/label';

// Username + auto-generated domain input.
//
// The user only types the username (e.g. "teacher"); the school domain
// (e.g. "@phi.com") is generated from the school identifier and shown as
// a read-only suffix. The parent form is responsible for combining the two
// into the complete login_id before saving (see buildLoginId).
export default function UsernameDomainInput({
  label = undefined,
  required = false,
  labelExtra = undefined,
  username,
  onUsernameChange,
  domain,
  placeholder = '',
  id = 'login_username',
  hint = undefined,
}) {
  return (
    <div className="space-y-2">
      {label && (
        <Label htmlFor={id}>
          {label}{required && <span className="text-destructive ml-0.5">*</span>}
          {labelExtra && <span className="text-xs text-muted-foreground font-normal ml-1">{labelExtra}</span>}
        </Label>
      )}
      <div className="flex">
        <input
          id={id}
          type="text"
          placeholder={placeholder}
          value={username}
          onChange={(e) => onUsernameChange(e.target.value)}
          className="flex h-9 flex-1 min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-r-none border-r-0 disabled:cursor-not-allowed disabled:opacity-50"
          autoComplete="off"
        />
        <span className="inline-flex items-center px-3 h-9 rounded-r-md border border-l-0 border-input bg-muted text-muted-foreground text-sm font-medium whitespace-nowrap select-none">
          {domain || '@—'}
        </span>
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}