import bcrypt from 'npm:bcryptjs@2.4.3';
import { waitUntil } from "base44:runtime";
import { syncToSupabase } from "./supabaseSync.ts";
import { normalizeAdmissionNumber } from "./schoolAuth.ts";
import { bulkSyncCredentials } from "./bulkCredentials.ts";

// ─────────────────────────────────────────────────────────────────────────
// STUDENT BULK IMPORT EXECUTOR  (shared by studentData + importProcessor)
//
// Extracted so both the synchronous bulk_create action and the background
// importProcessor worker run identical logic — no code duplication.
//
// school_id is forced onto every record; admission numbers + login IDs are
// generated and uniqueness-checked server-side.  Passwords are pre-hashed
// in parallel at rounds=8, and entities are bulkCreated in 500-row chunks.
// ─────────────────────────────────────────────────────────────────────────

export async function executeStudentBulkCreate(svc, schoolId, schoolIdentifier, admin, rows) {
  if (!Array.isArray(rows) || !rows.length) {
    return { success: 0, failed: 0, duplicateRows: 0, failedRows: [], totalRows: 0 };
  }

  // Resolve the default branch once (for non-branch schools).
  let defaultBranchId = null;
  if (!admin.has_branches) {
    const defaults = await svc.entities.Branch.filter({ school_id: schoolId, is_default: true });
    defaultBranchId = (defaults && defaults[0] && defaults[0].id) || null;
  }

  // Build a branch-identifier → id map for branch schools.
  let branchMap = {};
  if (admin.has_branches) {
    const allBranches = await svc.entities.Branch.filter({ school_id: schoolId });
    for (const b of allBranches) {
      branchMap[String(b.branch_identifier || '').toUpperCase()] = b.id;
    }
  }

  // Verify class_ids belong to this school (server-side).
  const classIds = Array.from(new Set(rows.map((r) => r.class_id).filter(Boolean)));
  const validClassIds = new Set();
  if (classIds.length) {
    const classes = await svc.entities.Class.filter({ id: { $in: classIds }, school_id: schoolId });
    for (const c of (classes || [])) validClassIds.add(c.id);
  }

  // Prepare each row: resolve branch, generate admission number + login id.
  const prepared = [];
  for (const r of rows) {
    if (!r.full_name || !r.admission_suffix || !r.section || !r.class_id) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Missing required fields' }));
      continue;
    }
    if (!validClassIds.has(r.class_id)) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Class not found in your school' }));
      continue;
    }
    let branchIdentifier = null;
    let resolvedBranchId = null;
    if (admin.has_branches) {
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
      _admissionNumber: admissionNumber, _loginId: loginId,
      _branchId: resolvedBranchId, _skip: false,
    }));
  }

  // Batch uniqueness check — catches cross-school duplicates.
  const allLoginIds = prepared.filter(function (p) { return p._loginId; }).map(function (p) { return p._loginId; });
  const existingLogin = new Set();
  const existingAdm = new Set();
  if (allLoginIds.length) {
    const dupUsers = await svc.entities.SchoolUser.filter({ login_id: { $in: allLoginIds } });
    for (const u of (dupUsers || [])) existingLogin.add(String(u.login_id).toLowerCase());
    const allAdm = prepared.filter(function (p) { return p._admissionNumber; }).map(function (p) { return String(p._admissionNumber).toLowerCase(); });
    if (allAdm.length) {
      const dupStudents = await svc.entities.Student.filter({ admission_number: { $in: allAdm } });
      for (const s of (dupStudents || [])) existingAdm.add(String(s.admission_number).toLowerCase());
    }
  }

  let duplicateCount = 0;
  const failedRows = [];
  const seenInBatch = new Set();
  const validRows = [];
  for (const r of prepared) {
    if (r._skip) {
      failedRows.push({ full_name: r.full_name, admission_number: r.admission_suffix, _failReason: r._reason });
      continue;
    }
    const loginId = r._loginId;
    const admLower = String(r._admissionNumber).toLowerCase();
    if (existingLogin.has(loginId) || existingAdm.has(admLower) || seenInBatch.has(loginId)) {
      duplicateCount++;
      failedRows.push({ full_name: r.full_name, admission_number: r._admissionNumber, _failReason: 'Admission number already registered on the platform' });
      continue;
    }
    seenInBatch.add(loginId);
    validRows.push(r);
  }

  // Pre-hash all passwords in parallel (rounds=8 for bulk imports).
  const passwordHashes = await Promise.all(
    validRows.map(function (r) {
      const rawPassword = (r.password && String(r.password).trim()) || r.admission_suffix;
      return bcrypt.hash(String(rawPassword), 8);
    })
  );
  const hashMap = new Map();
  validRows.forEach(function (r, i) { hashMap.set(r, passwordHashes[i]); });

  // bulkCreate SchoolUsers in chunks of 500.
  const CHUNK = 500;
  const createdPairs = [];
  for (let i = 0; i < validRows.length; i += CHUNK) {
    const chunk = validRows.slice(i, i + CHUNK);
    const userPayloads = chunk.map(function (r) {
      return {
        login_id: r._loginId, password: hashMap.get(r), role: 'student',
        full_name: String(r.full_name).trim(), school_id: schoolId,
      };
    });
    try {
      const created = await svc.entities.SchoolUser.bulkCreate(userPayloads);
      const createdMap = new Map();
      for (const u of created) createdMap.set(u.login_id, u);
      for (const r of chunk) {
        const u = createdMap.get(r._loginId);
        if (u) createdPairs.push({ user: u, row: r });
      }
    } catch (err) {
      for (const r of chunk) {
        try {
          const u = await svc.entities.SchoolUser.create({
            login_id: r._loginId, password: hashMap.get(r), role: 'student',
            full_name: String(r.full_name).trim(), school_id: schoolId,
          });
          createdPairs.push({ user: u, row: r });
        } catch (e) {
          failedRows.push({ full_name: r.full_name, admission_number: r._admissionNumber, _failReason: e?.message || 'Unknown error' });
        }
      }
    }
  }

  // bulkCreate Students in chunks, mapping user_ids.
  const createdStudents = [];
  for (let i = 0; i < createdPairs.length; i += CHUNK) {
    const chunk = createdPairs.slice(i, i + CHUNK);
    const studentPayloads = chunk.map(function (cu) {
      const r = cu.row;
      const sd = {
        user_id: cu.user.id, full_name: String(r.full_name).trim(),
        admission_number: r._admissionNumber, class_id: r.class_id,
        section: r.section, branch_id: r._branchId, school_id: schoolId,
      };
      if (r.email && String(r.email).trim()) sd.email = String(r.email).trim().toLowerCase();
      if (r.department_id) sd.department_id = r.department_id;
      return sd;
    });
    try {
      const created = await svc.entities.Student.bulkCreate(studentPayloads);
      created.forEach(function (s) { createdStudents.push(s); });
    } catch (err) {
      for (const cu of chunk) {
        const r = cu.row;
        const sd = {
          user_id: cu.user.id, full_name: String(r.full_name).trim(),
          admission_number: r._admissionNumber, class_id: r.class_id,
          section: r.section, branch_id: r._branchId, school_id: schoolId,
        };
        if (r.email && String(r.email).trim()) sd.email = String(r.email).trim().toLowerCase();
        if (r.department_id) sd.department_id = r.department_id;
        try {
          const s = await svc.entities.Student.create(sd);
          createdStudents.push(s);
        } catch (e) {
          try { await svc.entities.SchoolUser.delete(cu.user.id); } catch (err2) {}
          failedRows.push({ full_name: r.full_name, admission_number: r._admissionNumber, _failReason: e?.message || 'Unknown error' });
        }
      }
    }
  }

  // Determine which pairs have both SchoolUser + Student (full success)
  // vs orphaned SchoolUsers (Student creation failed).
  const successfulUserIds = new Set(createdStudents.map(function (s) { return s.user_id; }));
  const successfulPairs = createdPairs.filter(function (p) { return successfulUserIds.has(p.user.id); });
  const orphanedPairs = createdPairs.filter(function (p) { return !successfulUserIds.has(p.user.id); });

  // Clean up orphaned SchoolUsers so login_ids can be re-used.
  for (const p of orphanedPairs) {
    try { await svc.entities.SchoolUser.delete(p.user.id); } catch (e) {}
  }

  // Create LoginCredential + LoginIndex for fully-imported users only.
  await bulkSyncCredentials(svc, successfulPairs, hashMap, schoolId, admin.has_branches);

  // Single background bulkInsert to Supabase per entity type.
  if (successfulPairs.length) waitUntil(syncToSupabase('SchoolUser', 'bulkInsert', successfulPairs.map(function (p) { return p.user; })));
  if (createdStudents.length) waitUntil(syncToSupabase('Student', 'bulkInsert', createdStudents));

  return {
    success: createdStudents.length,
    failed: failedRows.length,
    duplicateRows: duplicateCount,
    failedRows,
    totalRows: rows.length,
  };
}