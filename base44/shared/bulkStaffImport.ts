import bcrypt from 'npm:bcryptjs@2.4.3';
import { waitUntil } from "base44:runtime";
import { syncToSupabase } from "./supabaseSync.ts";
import { bulkSyncCredentials } from "./bulkCredentials.ts";

// ─────────────────────────────────────────────────────────────────────────
// STAFF BULK IMPORT EXECUTOR  (shared by staffData + importProcessor)
// ─────────────────────────────────────────────────────────────────────────

function generateDomain(identifier) {
  if (!identifier) return '';
  const cleaned = String(identifier).toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  if (!cleaned) return '';
  return `@${cleaned}.com`;
}
function buildLoginId(username, identifier) {
  const domain = generateDomain(identifier);
  const u = String(username || '').trim().toLowerCase();
  if (!u || !domain) return '';
  return `${u}${domain}`;
}

export async function executeStaffBulkCreate(svc, schoolId, schoolIdentifier, admin, rows) {
  if (!Array.isArray(rows) || !rows.length) {
    return { success: 0, failed: 0, duplicateRows: 0, failedRows: [], totalRows: 0 };
  }

  // Branch identifier → id map (school-verified) for multi-branch schools.
  const branchMap = {};
  if (admin.has_branches) {
    const allBranches = await svc.entities.Branch.filter({ school_id: schoolId });
    for (const b of (allBranches || [])) {
      branchMap[String(b.branch_identifier || '').toUpperCase()] = b.id;
    }
  }

  // Verify department + class ids belong to this school (server-side).
  const deptIds = Array.from(new Set(rows.map((r) => r.department_id).filter(Boolean)));
  const classIds = Array.from(new Set(rows.map((r) => r.assigned_class_id).filter(Boolean)));
  const validDeptIds = new Set();
  if (deptIds.length) {
    const depts = await svc.entities.Department.filter({ id: { $in: deptIds }, school_id: schoolId });
    for (const d of (depts || [])) validDeptIds.add(d.id);
  }
  const validClassIds = new Set();
  if (classIds.length) {
    const classes = await svc.entities.Class.filter({ id: { $in: classIds }, school_id: schoolId });
    for (const c of (classes || [])) validClassIds.add(c.id);
  }

  // Prepare each row: build login_id, resolve branch, validate refs.
  const prepared = [];
  for (const r of rows) {
    if (!r.full_name || !String(r.full_name).trim() || !r.username || !String(r.username).trim()) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Missing full_name or username' }));
      continue;
    }
    const loginId = buildLoginId(r.username, schoolIdentifier);
    if (!loginId) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Invalid username' }));
      continue;
    }
    let resolvedBranchId = null;
    if (admin.has_branches) {
      const bi = String(r.branch_identifier || '').trim().toUpperCase();
      resolvedBranchId = branchMap[bi] || null;
      if (!resolvedBranchId) {
        prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Branch not found in your school' }));
        continue;
      }
    }
    if (r.department_id && !validDeptIds.has(r.department_id)) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Department not found in your school' }));
      continue;
    }
    if (r.assigned_class_id && !validClassIds.has(r.assigned_class_id)) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: 'Assigned class not found in your school' }));
      continue;
    }
    prepared.push(Object.assign({}, r, { _loginId: loginId, _branchId: resolvedBranchId, _skip: false }));
  }

  // Batch uniqueness check across all generated login ids (global).
  const allLoginIds = prepared.filter((p) => p._loginId).map((p) => p._loginId);
  const existingLogin = new Set();
  if (allLoginIds.length) {
    const dupUsers = await svc.entities.SchoolUser.filter({ login_id: { $in: allLoginIds } });
    for (const u of (dupUsers || [])) existingLogin.add(String(u.login_id).toLowerCase());
  }

  let duplicateCount = 0;
  const failedRows = [];
  const seenInBatch = new Set();
  const validRows = [];
  for (const r of prepared) {
    if (r._skip) {
      failedRows.push({ full_name: r.full_name, username: r.username, _failReason: r._reason });
      continue;
    }
    if (existingLogin.has(r._loginId) || seenInBatch.has(r._loginId)) {
      duplicateCount++;
      failedRows.push({ full_name: r.full_name, username: r.username, _failReason: 'Username already registered on the platform' });
      continue;
    }
    const rawPassword = (r.password && String(r.password).trim()) || String(r.username).trim();
    if (String(rawPassword).length < 6) {
      failedRows.push({ full_name: r.full_name, username: r.username, _failReason: 'Password must be at least 6 characters' });
      continue;
    }
    seenInBatch.add(r._loginId);
    validRows.push(r);
  }

  // Pre-hash all passwords in parallel (rounds=8 for bulk imports).
  const passwordHashes = await Promise.all(
    validRows.map(function (r) {
      const rawPassword = (r.password && String(r.password).trim()) || String(r.username).trim();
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
        login_id: r._loginId, password: hashMap.get(r), role: 'staff',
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
            login_id: r._loginId, password: hashMap.get(r), role: 'staff',
            full_name: String(r.full_name).trim(), school_id: schoolId,
          });
          createdPairs.push({ user: u, row: r });
        } catch (e) {
          failedRows.push({ full_name: r.full_name, username: r.username, _failReason: e?.message || 'Unknown error' });
        }
      }
    }
  }

  // bulkCreate StaffMembers in chunks, mapping user_ids.
  const createdStaff = [];
  const classUpdates = [];
  for (let i = 0; i < createdPairs.length; i += CHUNK) {
    const chunk = createdPairs.slice(i, i + CHUNK);
    const staffPayloads = chunk.map(function (cu) {
      const r = cu.row;
      const sd = {
        user_id: cu.user.id, full_name: String(r.full_name).trim(),
        email: r._loginId, school_id: schoolId,
      };
      if (r._branchId) sd.branch_id = r._branchId;
      if (r.department_id && validDeptIds.has(r.department_id)) sd.department_id = r.department_id;
      if (r.gmail && String(r.gmail).trim()) sd.gmail = String(r.gmail).trim();
      return sd;
    });
    try {
      const created = await svc.entities.StaffMember.bulkCreate(staffPayloads);
      const createdMap = new Map();
      for (const s of created) createdMap.set(s.user_id, s);
      for (const cu of chunk) {
        const s = createdMap.get(cu.user.id);
        if (!s) continue;
        createdStaff.push(s);
        const r = cu.row;
        if (r.assigned_class_id && validClassIds.has(r.assigned_class_id)) {
          classUpdates.push({ classId: r.assigned_class_id, staffId: s.id });
        }
      }
    } catch (err) {
      for (const cu of chunk) {
        const r = cu.row;
        const sd = {
          user_id: cu.user.id, full_name: String(r.full_name).trim(),
          email: r._loginId, school_id: schoolId,
        };
        if (r._branchId) sd.branch_id = r._branchId;
        if (r.department_id && validDeptIds.has(r.department_id)) sd.department_id = r.department_id;
        if (r.gmail && String(r.gmail).trim()) sd.gmail = String(r.gmail).trim();
        try {
          const s = await svc.entities.StaffMember.create(sd);
          createdStaff.push(s);
          if (r.assigned_class_id && validClassIds.has(r.assigned_class_id)) {
            classUpdates.push({ classId: r.assigned_class_id, staffId: s.id });
          }
        } catch (e) {
          try { await svc.entities.SchoolUser.delete(cu.user.id); } catch (err2) {}
          failedRows.push({ full_name: r.full_name, username: r.username, _failReason: e?.message || 'Unknown error' });
        }
      }
    }
  }

  // Apply class-teacher assignments (batched) + mirror writes (background).
  if (classUpdates.length) {
    try {
      await svc.entities.Class.bulkUpdate(
        classUpdates.map(function (cu) { return { id: cu.classId, class_teacher_id: cu.staffId }; })
      );
    } catch (e) {
      for (const cu of classUpdates) {
        try { await svc.entities.Class.update(cu.classId, { class_teacher_id: cu.staffId }); } catch (err) {}
      }
    }
  }
  if (classUpdates.length) waitUntil(syncToSupabase('Class', 'bulkUpdate', classUpdates.map(function (c) { return { id: c.classId, class_teacher_id: c.staffId }; })));

  // Determine which pairs have both SchoolUser + StaffMember (full success)
  // vs orphaned SchoolUsers (StaffMember creation failed).
  const successfulUserIds = new Set(createdStaff.map(function (s) { return s.user_id; }));
  const successfulPairs = createdPairs.filter(function (p) { return successfulUserIds.has(p.user.id); });
  const orphanedPairs = createdPairs.filter(function (p) { return !successfulUserIds.has(p.user.id); });

  // Clean up orphaned SchoolUsers so login_ids can be re-used.
  for (const p of orphanedPairs) {
    try { await svc.entities.SchoolUser.delete(p.user.id); } catch (e) {}
  }

  // Create LoginCredential + LoginIndex for fully-imported users only.
  await bulkSyncCredentials(svc, successfulPairs, hashMap, schoolId, admin.has_branches);

  if (successfulPairs.length) waitUntil(syncToSupabase('SchoolUser', 'bulkInsert', successfulPairs.map(function (p) { return p.user; })));
  if (createdStaff.length) waitUntil(syncToSupabase('StaffMember', 'bulkInsert', createdStaff));

  return {
    success: createdStaff.length,
    failed: failedRows.length,
    duplicateRows: duplicateCount,
    failedRows,
    totalRows: rows.length,
  };
}

export { buildLoginId, generateDomain };