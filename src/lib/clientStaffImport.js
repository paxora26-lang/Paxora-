// ─────────────────────────────────────────────────────────────────────────
// CLIENT-SIDE STAFF IMPORT (ZERO INTEGRATION CREDITS)
//
// Fallback for StaffCsvImport when the staffData backend function is
// unavailable (integration credits exhausted).  Replicates the essential
// logic of executeStaffBulkCreate using direct entity API calls:
//   1. Build login_id from username + school domain
//   2. Check global uniqueness via LoginIndex
//   3. Hash passwords with bcryptjs (client-side)
//   4. Create SchoolUser + LoginCredential + LoginIndex + StaffMember
//   5. Assign class-teacher if specified
//   6. Track success / failure / duplicates
//
// school_id is auto-injected by the data proxy on every create.
// ─────────────────────────────────────────────────────────────────────────

import { base44 } from '@/api/base44Client';
import { hashPasswordClient, syncCredential } from '@/lib/credentialSync';
import { buildLoginId } from '@/lib/loginDomain';
import { validateLoginUniqueness } from '@/lib/globalUniqueness';

export async function clientSideStaffImport(rows, schoolId, schoolIdentifier, hasBranches, activeBranches, departments, classes) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { success: 0, failed: 0, duplicateRows: 0, failedRows: [], totalRows: 0 };
  }

  // Build branch-identifier → id map for branch schools.
  const branchMap = {};
  if (hasBranches && activeBranches) {
    for (const b of activeBranches) {
      branchMap[String(b.branch_identifier || '').toUpperCase()] = b.id;
    }
  }

  // Prepare each row: build login_id, resolve branch.
  const prepared = [];
  for (const r of rows) {
    if (!r.full_name || !r.username) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Missing full_name or username' }));
      continue;
    }
    const loginId = buildLoginId(r.username, schoolIdentifier);
    if (!loginId) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Invalid username or school identifier' }));
      continue;
    }
    let resolvedBranchId = null;
    if (hasBranches) {
      const bi = String(r.branch_identifier || '').trim().toUpperCase();
      resolvedBranchId = branchMap[bi] || null;
      if (!resolvedBranchId) {
        prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Branch not found' }));
        continue;
      }
    }
    prepared.push(Object.assign({}, r, {
      _loginId: loginId,
      _branchId: resolvedBranchId,
      _skip: false,
    }));
  }

  // Uniqueness check + duplicate detection.
  const failedRows = [];
  let duplicateCount = 0;
  const validRows = [];
  const seenInBatch = new Set();

  for (const r of prepared) {
    if (r._skip) {
      failedRows.push({ full_name: r.full_name, username: r.username, _failReason: r._reason, _rowNum: r._rowNum });
      continue;
    }
    const loginId = r._loginId;
    if (seenInBatch.has(loginId)) {
      duplicateCount++;
      failedRows.push({ full_name: r.full_name, username: r.username, _failReason: 'Duplicate username in file', _rowNum: r._rowNum });
      continue;
    }
    seenInBatch.add(loginId);

    // Check global uniqueness via LoginIndex (open read, no credits).
    try {
      const { valid: unique } = await validateLoginUniqueness(loginId, 'username');
      if (!unique) {
        duplicateCount++;
        failedRows.push({ full_name: r.full_name, username: r.username, _failReason: 'Username already registered on the platform', _rowNum: r._rowNum });
        continue;
      }
    } catch {
      // If uniqueness check fails, proceed — the create will fail if duplicate.
    }

    // Validate password length.
    const rawPassword = (r.password && String(r.password).trim()) || String(r.username).trim();
    if (String(rawPassword).length < 6) {
      failedRows.push({ full_name: r.full_name, username: r.username, _failReason: 'Password must be at least 6 characters', _rowNum: r._rowNum });
      continue;
    }

    validRows.push(r);
  }

  // Process each valid row: hash password, create SchoolUser + credentials + StaffMember.
  let success = 0;
  for (const r of validRows) {
    try {
      const rawPassword = (r.password && String(r.password).trim()) || String(r.username).trim();
      const hash = await hashPasswordClient(String(rawPassword));

      // Create SchoolUser (login account) — data proxy injects school_id.
      const user = await base44.entities.SchoolUser.create({
        login_id: r._loginId,
        password: hash,
        role: 'staff',
        full_name: String(r.full_name).trim(),
        account_status: 'active',
      });

      // Sync LoginCredential + LoginIndex — critical for login.
      try {
        await syncCredential({
          login_id: r._loginId,
          password_hash: hash,
          school_id: schoolId,
          role: 'staff',
          account_status: 'active',
          full_name: String(r.full_name).trim(),
          branch_id: r._branchId,
          has_branches: hasBranches,
        });
      } catch (syncErr) {
        console.warn('[clientStaffImport] credential sync failed for', r._loginId, syncErr?.message);
      }

      // Create StaffMember profile — data proxy injects school_id + branch_id.
      const staffData = {
        user_id: user.id,
        full_name: String(r.full_name).trim(),
        email: r._loginId,
      };
      if (r._branchId) staffData.branch_id = r._branchId;
      if (r.department_id) staffData.department_id = r.department_id;
      if (r.gmail && String(r.gmail).trim()) staffData.gmail = String(r.gmail).trim();

      const staff = await base44.entities.StaffMember.create(staffData);

      // Assign class-teacher if specified.
      if (r.assigned_class_id) {
        try {
          await base44.entities.Class.update(r.assigned_class_id, { class_teacher_id: staff.id });
        } catch (classErr) {
          console.warn('[clientStaffImport] class teacher assignment failed', classErr?.message);
        }
      }

      success++;
    } catch (err) {
      failedRows.push({ full_name: r.full_name, username: r.username, _failReason: err?.message || 'Unknown error', _rowNum: r._rowNum });
    }
  }

  return {
    success,
    failed: failedRows.length,
    duplicateRows: duplicateCount,
    failedRows,
    totalRows: rows.length,
  };
}