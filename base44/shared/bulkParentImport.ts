import bcrypt from 'npm:bcryptjs@2.4.3';
import { waitUntil } from "base44:runtime";
import { syncToSupabase } from "./supabaseSync.ts";
import { buildLoginId } from "./bulkStaffImport.ts";
import { bulkSyncCredentials } from "./bulkCredentials.ts";

// ─────────────────────────────────────────────────────────────────────────
// PARENT BULK IMPORT EXECUTOR  (shared by parentData + importProcessor)
// ─────────────────────────────────────────────────────────────────────────

/**
 * Flexible admission-number matching (TypeScript mirror of the frontend
 * findStudentByAdmissionNumber in src/lib/admissionNumber.js).
 *
 * Accepts full admission numbers, suffix-only, or suffix-with-section.
 */
function findStudentByAdmissionNumberTS(
  admValue: string,
  students: any[],
  classId?: string | null
): any | null {
  const raw = String(admValue || '').trim();
  if (!raw || !students || !students.length) return null;

  const lower = raw.toLowerCase();

  // 1. Exact match
  let match = students.find(
    (s) => String(s.admission_number || '').trim().toLowerCase() === lower
  );
  if (match) return match;

  // 2. Strip leading slashes, try exact match
  const stripped = raw.replace(/^\/+/, '').trim().toLowerCase();
  match = students.find(
    (s) => String(s.admission_number || '').trim().toLowerCase() === stripped
  );
  if (match) return match;

  // 3. Suffix match — student's admission number ends with "/{stripped}"
  let suffixMatches = students.filter((s) => {
    const full = String(s.admission_number || '').trim().toLowerCase();
    return full.endsWith('/' + stripped);
  });

  // 4. If class provided, narrow by class_id
  if (classId && suffixMatches.length > 1) {
    const byClass = suffixMatches.filter((s) => s.class_id === classId);
    if (byClass.length === 1) return byClass[0];
  }

  if (suffixMatches.length === 1) return suffixMatches[0];

  // 5. Broader suffix match (without leading slash separator)
  if (suffixMatches.length === 0) {
    const broadMatches = students.filter((s) => {
      const full = String(s.admission_number || '').trim().toLowerCase();
      return full.endsWith(stripped) && full !== stripped;
    });
    if (classId && broadMatches.length > 1) {
      const byClass = broadMatches.filter((s) => s.class_id === classId);
      if (byClass.length === 1) return byClass[0];
    }
    if (broadMatches.length === 1) return broadMatches[0];
  }

  return null;
}

export async function executeParentBulkCreate(svc, schoolId, schoolIdentifier, admin, rows) {
  if (!Array.isArray(rows) || !rows.length) {
    return { success: 0, failed: 0, duplicateRows: 0, failedRows: [], totalRows: 0 };
  }

  // Branch identifier → id map (school-verified).
  const branchMap = {};
  if (admin.has_branches) {
    const allBranches = await svc.entities.Branch.filter({ school_id: schoolId });
    for (const b of (allBranches || [])) {
      branchMap[String(b.branch_identifier || '').toUpperCase()] = b.id;
    }
  }
  // Default branch for non-branch schools (resolved once).
  let defaultBranchId = null;
  if (!admin.has_branches) {
    const defaults = await svc.entities.Branch.filter({ school_id: schoolId, is_default: true });
    defaultBranchId = (defaults && defaults[0] && defaults[0].id) || null;
  }

  // Fetch ALL students for this school — needed for flexible admission-number
  // matching (suffix matching requires the full list, not just exact matches).
  const allStudents = await svc.entities.Student.filter({ school_id: schoolId });

  // Build class-name → class map for optional class verification + disambiguation.
  const allClasses = await svc.entities.Class.filter({ school_id: schoolId });
  const classMap = new Map();
  for (const c of (allClasses || [])) {
    const name = String(c.name || '').toLowerCase();
    const letter = c.section_letter ? ` ${c.section_letter}` : '';
    const full = `${name}${letter}`.toLowerCase();
    classMap.set(full, c);
    classMap.set(name, c);
  }

  // Prepare each row.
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
    const admNums = Array.isArray(r.student_admission_numbers)
      ? r.student_admission_numbers.map((a) => String(a).trim().toLowerCase()).filter(Boolean)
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
      let classId: string | null = null;
      if (csvCls && String(csvCls).trim()) {
        const cls = classMap.get(String(csvCls).trim().toLowerCase());
        if (cls) classId = cls.id;
      }
      const stu = findStudentByAdmissionNumberTS(a, allStudents, classId);
      if (!stu) { missing = a; break; }
      // Optional class verification.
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
      prepared.push(Object.assign({}, r, { _skip: true, _reason: `Student admission number "${missing}" not found in your school` }));
      continue;
    }
    if (classMismatch) {
      prepared.push(Object.assign({}, r, { _skip: true, _reason: classMismatch }));
      continue;
    }
    // Resolve branch: from first linked student, else branch column, else default.
    let resolvedBranchId = null;
    if (admin.has_branches) {
      if (firstStudent && firstStudent.branch_id) {
        resolvedBranchId = firstStudent.branch_id;
      } else if (r.branch_identifier) {
        resolvedBranchId = branchMap[String(r.branch_identifier).trim().toUpperCase()] || null;
      }
      if (!resolvedBranchId) {
        prepared.push(Object.assign({}, r, { _skip: true, _reason: 'No branch could be determined for this parent' }));
        continue;
      }
    } else {
      resolvedBranchId = defaultBranchId;
    }
    prepared.push(Object.assign({}, r, {
      _loginId: loginId, _branchId: resolvedBranchId,
      _studentIds: linkedIds, _skip: false,
    }));
  }

  // Batch uniqueness on login ids (global).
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
        login_id: r._loginId, password: hashMap.get(r), role: 'parent',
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
            login_id: r._loginId, password: hashMap.get(r), role: 'parent',
            full_name: String(r.full_name).trim(), school_id: schoolId,
          });
          createdPairs.push({ user: u, row: r });
        } catch (e) {
          failedRows.push({ full_name: r.full_name, username: r.username, _failReason: e?.message || 'Unknown error' });
        }
      }
    }
  }

  // bulkCreate Parents in chunks, mapping user_ids + student links.
  const createdParents = [];
  for (let i = 0; i < createdPairs.length; i += CHUNK) {
    const chunk = createdPairs.slice(i, i + CHUNK);
    const parentPayloads = chunk.map(function (cu) {
      const r = cu.row;
      const pd = {
        user_id: cu.user.id, full_name: String(r.full_name).trim(),
        email: r._loginId, student_ids: r._studentIds,
        school_id: schoolId, branch_id: r._branchId,
      };
      if (r.phone && String(r.phone).trim()) pd.phone = String(r.phone).trim();
      if (r.gmail && String(r.gmail).trim()) pd.gmail = String(r.gmail).trim();
      return pd;
    });
    try {
      const created = await svc.entities.Parent.bulkCreate(parentPayloads);
      const createdMap = new Map();
      for (const p of created) createdMap.set(p.user_id, p);
      for (const cu of chunk) {
        const p = createdMap.get(cu.user.id);
        if (p) createdParents.push(p);
      }
    } catch (err) {
      for (const cu of chunk) {
        const r = cu.row;
        const pd = {
          user_id: cu.user.id, full_name: String(r.full_name).trim(),
          email: r._loginId, student_ids: r._studentIds,
          school_id: schoolId, branch_id: r._branchId,
        };
        if (r.phone && String(r.phone).trim()) pd.phone = String(r.phone).trim();
        if (r.gmail && String(r.gmail).trim()) pd.gmail = String(r.gmail).trim();
        try {
          const p = await svc.entities.Parent.create(pd);
          createdParents.push(p);
        } catch (e) {
          try { await svc.entities.SchoolUser.delete(cu.user.id); } catch (err2) {}
          failedRows.push({ full_name: r.full_name, username: r.username, _failReason: e?.message || 'Unknown error' });
        }
      }
    }
  }

  // Determine which pairs have both SchoolUser + Parent (full success)
  // vs orphaned SchoolUsers (Parent creation failed).
  const successfulUserIds = new Set(createdParents.map(function (p) { return p.user_id; }));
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
  if (createdParents.length) waitUntil(syncToSupabase('Parent', 'bulkInsert', createdParents));

  return {
    success: createdParents.length,
    failed: failedRows.length,
    duplicateRows: duplicateCount,
    failedRows,
    totalRows: rows.length,
  };
}