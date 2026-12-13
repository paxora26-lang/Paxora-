// ─────────────────────────────────────────────────────────────────────────
// CLIENT-SIDE PARENT IMPORT (ZERO INTEGRATION CREDITS)
//
// Fallback for ParentCsvImport when the parentData backend function is
// unavailable (integration credits exhausted).  Replicates the essential
// logic of executeParentBulkCreate using direct entity API calls:
//   1. Build login_id from username + school domain
//   2. Resolve student admission numbers → student IDs
//   3. Check global uniqueness via LoginIndex
//   4. Hash passwords with bcryptjs (client-side)
//   5. Create SchoolUser + LoginCredential + LoginIndex + Parent
//   6. Track success / failure / duplicates
//
// school_id is auto-injected by the data proxy on every create.
// ─────────────────────────────────────────────────────────────────────────

import { base44 } from '@/api/base44Client';
import { hashPasswordClient, syncCredential } from '@/lib/credentialSync';
import { buildLoginId } from '@/lib/loginDomain';
import { validateLoginUniqueness } from '@/lib/globalUniqueness';
import { formatClassName } from '@/lib/classUtils';
import { findStudentByAdmissionNumber } from '@/lib/admissionNumber';

export async function clientSideParentImport(rows, schoolId, schoolIdentifier, hasBranches, activeBranches, students, classes) {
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

  // Build class-name → class map for optional class verification + disambiguation.
  const classMap = new Map();
  if (classes && classes.length) {
    for (const c of classes) {
      classMap.set(formatClassName(c).toLowerCase(), c);
      classMap.set(String(c.name || '').toLowerCase(), c);
    }
  }

  // Prepare each row: build login_id, resolve students + branch.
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
    const admNums = Array.isArray(r.student_admission_numbers)
      ? r.student_admission_numbers.map(a => String(a).trim().toLowerCase()).filter(Boolean)
      : [];
    if (!admNums.length) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'At least one student admission number is required' }));
      continue;
    }
    const linkedIds = [];
    let missing = null;
    let classMismatch = null;
    let firstStudent = null;
    const csvClasses = Array.isArray(r.student_classes) ? r.student_classes : [];
    for (let idx = 0; idx < admNums.length; idx++) {
      const a = admNums[idx];
      // Resolve class first so we can use it to disambiguate admission numbers
      const csvCls = csvClasses[idx];
      let classId = null;
      if (csvCls && String(csvCls).trim()) {
        const cls = classMap.get(String(csvCls).trim().toLowerCase());
        if (cls) classId = cls.id;
      }
      const stu = findStudentByAdmissionNumber(a, students, classId);
      if (!stu) { missing = a; break; }
      // Optional class verification: if a class name is provided for this
      // child, confirm the student actually belongs to that class.
      if (csvCls && String(csvCls).trim()) {
        const cls = classMap.get(String(csvCls).trim().toLowerCase());
        if (cls && stu.class_id && cls.id !== stu.class_id) {
          classMismatch = `Student "${a}" is not in class "${csvCls}"`;
          break;
        }
      }
      linkedIds.push(stu.id);
      if (!firstStudent) firstStudent = stu;
    }
    if (missing) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: `Student admission number "${missing}" not found` }));
      continue;
    }
    if (classMismatch) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: classMismatch }));
      continue;
    }
    // Resolve branch: from first linked student, else branch column.
    let resolvedBranchId = null;
    if (hasBranches) {
      if (firstStudent && firstStudent.branch_id) {
        resolvedBranchId = firstStudent.branch_id;
      } else if (r.branch_identifier) {
        resolvedBranchId = branchMap[String(r.branch_identifier).trim().toUpperCase()] || null;
      }
      if (!resolvedBranchId) {
        prepared.push(Object.assign({}, r, { _skip: true, _reason: 'No branch could be determined for this parent' }));
        continue;
      }
    }
    prepared.push(Object.assign({}, r, {
      _loginId: loginId,
      _branchId: resolvedBranchId,
      _studentIds: linkedIds,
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

  // Process each valid row: hash password, create SchoolUser + credentials + Parent.
  let success = 0;
  for (const r of validRows) {
    try {
      const rawPassword = (r.password && String(r.password).trim()) || String(r.username).trim();
      const hash = await hashPasswordClient(String(rawPassword));

      // Create SchoolUser (login account) — data proxy injects school_id.
      const user = await base44.entities.SchoolUser.create({
        login_id: r._loginId,
        password: hash,
        role: 'parent',
        full_name: String(r.full_name).trim(),
        account_status: 'active',
      });

      // Sync LoginCredential + LoginIndex — critical for login.
      try {
        await syncCredential({
          login_id: r._loginId,
          password_hash: hash,
          school_id: schoolId,
          role: 'parent',
          account_status: 'active',
          full_name: String(r.full_name).trim(),
          branch_id: r._branchId,
          has_branches: hasBranches,
        });
      } catch (syncErr) {
        console.warn('[clientParentImport] credential sync failed for', r._loginId, syncErr?.message);
      }

      // Create Parent profile — data proxy injects school_id + branch_id.
      const parentData = {
        user_id: user.id,
        full_name: String(r.full_name).trim(),
        email: r._loginId,
        student_ids: r._studentIds,
      };
      if (r._branchId) parentData.branch_id = r._branchId;
      if (r.phone && String(r.phone).trim()) parentData.phone = String(r.phone).trim();
      if (r.gmail && String(r.gmail).trim()) parentData.gmail = String(r.gmail).trim();

      await base44.entities.Parent.create(parentData);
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