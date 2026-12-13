export interface SchoolAppMetadata {
  school_id: string;
  role: string;
  staff_role: string | null;
  branch_id: string | null;
  school_user_id: string;
  full_name: string | null;
  has_branches: boolean;
}

/**
 * Compares existing Supabase Auth user app_metadata against the authoritative
 * metadata computed from Postgres so we only invoke auth.admin.updateUserById
 * when claims actually changed (eliminating an extra network round-trip on
 * normal logins).
 */
export function hasAppMetadataChanged(
  existingMeta: Record<string, unknown> | null | undefined,
  nextMeta: SchoolAppMetadata
): boolean {
  if (!existingMeta || typeof existingMeta !== 'object') return true;
  return (
    (existingMeta.school_id ?? null) !== (nextMeta.school_id ?? null) ||
    (existingMeta.role ?? null) !== (nextMeta.role ?? null) ||
    (existingMeta.staff_role ?? null) !== (nextMeta.staff_role ?? null) ||
    (existingMeta.branch_id ?? null) !== (nextMeta.branch_id ?? null) ||
    (existingMeta.school_user_id ?? null) !== (nextMeta.school_user_id ?? null) ||
    (existingMeta.full_name ?? null) !== (nextMeta.full_name ?? null) ||
    Boolean(existingMeta.has_branches) !== Boolean(nextMeta.has_branches)
  );
}
