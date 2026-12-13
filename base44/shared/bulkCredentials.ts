import { waitUntil } from "base44:runtime";
import { syncToSupabase } from "./supabaseSync.ts";

// ─────────────────────────────────────────────────────────────────────────
// BULK CREDENTIAL SYNC  (shared by all three bulk import executors)
//
// Creates LoginCredential + LoginIndex records for backend-imported users
// so they can actually log in.  The login flow reads login_index first
// (to resolve school_id), then login_credential (for the password hash).
// Without BOTH records, the user gets "Invalid login credentials" — even
// though their SchoolUser + Student/StaffMember/Parent profiles exist.
//
// This was the #1 bulk-import bug: the single-create path created these
// records but the bulk executors did not.
// ─────────────────────────────────────────────────────────────────────────

export async function bulkSyncCredentials(svc, createdPairs, hashMap, schoolId, hasBranches) {
  if (!createdPairs || !createdPairs.length) return;

  const credPayloads = [];
  const indexPayloads = [];
  for (const { user, row } of createdPairs) {
    credPayloads.push({
      login_id: user.login_id,
      password_hash: hashMap.get(row),
      school_id: schoolId,
      role: user.role,
      account_status: 'active',
    });
    const idx = {
      login_id: user.login_id,
      school_id: schoolId,
      role: user.role,
      account_status: 'active',
      full_name: user.full_name,
      has_branches: !!hasBranches,
    };
    if (row._branchId) idx.branch_id = row._branchId;
    indexPayloads.push(idx);
  }

  // bulkCreate LoginCredentials (with single-create fallback)
  let createdCreds = [];
  try {
    createdCreds = await svc.entities.LoginCredential.bulkCreate(credPayloads);
  } catch {
    for (const p of credPayloads) {
      try { createdCreds.push(await svc.entities.LoginCredential.create(p)); } catch {}
    }
  }

  // bulkCreate LoginIndexes (with single-create fallback)
  let createdIndexes = [];
  try {
    createdIndexes = await svc.entities.LoginIndex.bulkCreate(indexPayloads);
  } catch {
    for (const p of indexPayloads) {
      try { createdIndexes.push(await svc.entities.LoginIndex.create(p)); } catch {}
    }
  }

  if (createdCreds.length) waitUntil(syncToSupabase('LoginCredential', 'bulkInsert', createdCreds));
  if (createdIndexes.length) waitUntil(syncToSupabase('LoginIndex', 'bulkInsert', createdIndexes));
}