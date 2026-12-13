// ─────────────────────────────────────────────────────────────────────────
// CLIENT-SIDE STUDENT IMPORT (ZERO INTEGRATION CREDITS)
//
// Fallback for StudentCsvImport when the studentData backend function is
// unavailable (integration credits exhausted).  Replicates the essential
// logic of executeStudentBulkCreate using direct entity API calls:
//   1. Generate admission numbers (prefix + suffix)
//   2. Check global uniqueness via LoginIndex (BATCHED — one query per 50)
//   3. Hash passwords with bcryptjs (client-side)
//   4. Create SchoolUser + LoginCredential + LoginIndex + Student
//   5. Track success / failure / duplicates
//
// Performance: uniqueness is checked in a single batched query (not one per
// row) and rows are created with bounded concurrency (5 at a time) so
// network round-trips overlap.  100 students now complete in a fraction of
// the time the old sequential-per-row loop took.
//
// school_id is auto-injected by the data proxy on every create.
// ─────────────────────────────────────────────────────────────────────────

import { base44 } from '@/api/base44Client';
import { hashPasswordClient, syncCredential } from '@/lib/credentialSync';
import { normalizeAdmissionNumber } from '@/lib/admissionNumber';
import { validateLoginUniqueness, batchCheckLoginUniqueness } from '@/lib/globalUniqueness';

export async function clientSideStudentImport(rows, schoolId, schoolIdentifier, hasBranches, activeBranches) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { success: 0, failed: 0, duplicateRows: 0, failedRows: [], totalRows: 0 };
  }

  // Resolve default branch for non-branch schools.
  let defaultBranchId = null;
  if (!hasBranches) {
    try {
      const defaults = await base44.entities.Branch.filter({ is_default: true }, undefined, 1, 0);
      defaultBranchId = defaults?.[0]?.id || null;
    } catch { /* non-fatal */ }
  }

  // Build branch-identifier → id map for branch schools.
  const branchMap = {};
  if (hasBranches && activeBranches) {
    for (const b of activeBranches) {
      branchMap[String(b.branch_identifier || '').toUpperCase()] = b.id;
    }
  }

  // Prepare each row: resolve branch, generate admission number + login id.
  const prepared = [];
  for (const r of rows) {
    if (!r.full_name || !r.admission_suffix || !r.section || !r.class_id) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Missing required fields' }));
      continue;
    }
    if (r.password && String(r.password).trim().length > 0 && String(r.password).trim().length < 6) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Password must be at least 6 characters' }));
      continue;
    }
    let branchIdentifier = null;
    let resolvedBranchId = null;
    if (hasBranches) {
      const bi = String(r.branch_identifier || '').trim().toUpperCase();
      resolvedBranchId = branchMap[bi] || null;
      branchIdentifier = bi;
      if (!resolvedBranchId) {
        prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Branch not found' }));
        continue;
      }
    } else {
      resolvedBranchId = defaultBranchId;
    }
    const admissionNumber = normalizeAdmissionNumber(schoolIdentifier, branchIdentifier, r.admission_suffix, r.class_section_letter);
    const loginId = admissionNumber.toLowerCase();
    prepared.push(Object.assign({}, r, {
      _admissionNumber: admissionNumber,
      _loginId: loginId,
      _branchId: resolvedBranchId,
      _skip: false,
    }));
  }

  // Separate skipped rows + detect intra-file duplicates.
  const failedRows = [];
  let duplicateCount = 0;
  const candidates = [];
  const seenInBatch = new Set();

  for (const r of prepared) {
    if (r._skip) {
      failedRows.push({ full_name: r.full_name, admission_number: r.admission_suffix, _failReason: r._reason, _rowNum: r._rowNum });
      continue;
    }
    const loginId = r._loginId;
    if (seenInBatch.has(loginId)) {
      duplicateCount++;
      failedRows.push({ full_name: r.full_name, admission_number: r._admissionNumber, _failReason: 'Duplicate admission number in file', _rowNum: r._rowNum });
      continue;
    }
    seenInBatch.add(loginId);
    candidates.push(r);
  }

  // Batch uniqueness check — ONE query per 50 login_ids instead of one per
  // row.  This collapses 100 sequential network calls into ~2.
  const validRows = [];
  if (candidates.length > 0) {
    try {
      const taken = await batchCheckLoginUniqueness(candidates.map(r => r._loginId));
      for (const r of candidates) {
        if (taken.has(r._loginId)) {
          duplicateCount++;
          failedRows.push({ full_name: r.full_name, admission_number: r._admissionNumber, _failReason: 'Admission number already registered', _rowNum: r._rowNum });
        } else {
          validRows.push(r);
        }
      }
    } catch {
      // Fallback to per-row check if the batch query fails.
      for (const r of candidates) {
        try {
          const { valid } = await validateLoginUniqueness(r._admissionNumber, 'admission number');
          if (!valid) {
            duplicateCount++;
            failedRows.push({ full_name: r.full_name, admission_number: r._admissionNumber, _failReason: 'Admission number already registered', _rowNum: r._rowNum });
          } else {
            validRows.push(r);
          }
        } catch {
          validRows.push(r);
        }
      }
    }
  }

  // Process valid rows with bounded concurrency (5 at a time) so network
  // round-trips overlap instead of running strictly sequential.
  let success = 0;
  const CONCURRENCY = 5;
  let cursor = 0;
  async function worker() {
    while (cursor < validRows.length) {
      const i = cursor++;
      const r = validRows[i];
      try {
        const rawPassword = (r.password && String(r.password).trim()) || r.admission_suffix;
        const hash = await hashPasswordClient(String(rawPassword));

        // Create SchoolUser (login account) — data proxy injects school_id.
        const user = await base44.entities.SchoolUser.create({
          login_id: r._loginId,
          password: hash,
          role: 'student',
          full_name: String(r.full_name).trim(),
          account_status: 'active',
        });
        if (!user?.id) {
          throw new Error('Failed to create student user account');
        }

        // Sync LoginCredential + LoginIndex — critical for login.  Errors
        // are non-fatal (the SchoolUser + Student are already created), but
        // we log them so the admin knows to reset the password later.
        try {
          await syncCredential({
            login_id: r._loginId,
            password_hash: hash,
            school_id: schoolId,
            role: 'student',
            account_status: 'active',
            full_name: String(r.full_name).trim(),
            branch_id: r._branchId,
            has_branches: hasBranches,
          });
        } catch (syncErr) {
          console.warn('[clientStudentImport] credential sync failed for', r._loginId, syncErr?.message);
        }

        // Create Student profile — data proxy injects school_id + branch_id.
        const studentData = {
          user_id: user.id,
          full_name: String(r.full_name).trim(),
          admission_number: r._admissionNumber,
          class_id: r.class_id,
          section: r.section,
          branch_id: r._branchId,
        };
        if (r.email && String(r.email).trim()) studentData.email = String(r.email).trim().toLowerCase();
        if (r.department_id) studentData.department_id = r.department_id;

        await base44.entities.Student.create(studentData);
        success++;
      } catch (err) {
        failedRows.push({ full_name: r.full_name, admission_number: r._admissionNumber, _failReason: err?.message || 'Unknown error', _rowNum: r._rowNum });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, validRows.length) }, worker));

  return {
    success,
    failed: failedRows.length,
    duplicateRows: duplicateCount,
    failedRows,
    totalRows: rows.length,
  };
}