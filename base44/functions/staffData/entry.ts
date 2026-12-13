import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import bcrypt from 'npm:bcryptjs@2.4.3';
import { verifyAdmin } from '../../shared/schoolAuth.ts';
import { waitUntil } from "base44:runtime";
import { syncToSupabase, deleteByLoginId } from "../../shared/supabaseSync.ts";
import { executeStaffBulkCreate } from '../../shared/bulkStaffImport.ts';

// ─────────────────────────────────────────────────────────────────────────
// SERVER-VERIFIED STAFF CRUD  (multi-tenant safe)
//
// school_id is resolved SERVER-SIDE from the verified admin's own
// SchoolUser record and forced onto every read/write.  Login emails +
// passwords are generated/hashed server-side so the browser can never
// inject a login_id into another school or bypass global uniqueness.
//
// Actions: create | update | delete | set_account_status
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

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;
    const body = await req.json();
    const { action, admin_user_id } = body;

    const admin = await verifyAdmin(svc, admin_user_id);
    if (!admin) return Response.json({ error: 'Admin access required' }, { status: 403 });
    const schoolId = admin.school_id;
    const schoolIdentifier = admin.school_identifier || '';

    // ── LIST PAGINATED: DB-level skip/limit + streaming search ──────────
    // Returns only the current page of staff + total count + resolved
    // department names + assigned class names + user account status, so
    // the browser never downloads the full staff list.
    if (action === 'list_paginated') {
      const pageNum = Math.max(1, Number(body.page) || 1);
      const perPage = Math.min(100, Math.max(1, Number(body.per_page) || 20));
      const search = String(body.search || '').toLowerCase();

      const sFilter = { school_id: schoolId };
      const skip = (pageNum - 1) * perPage;

      // ── No search: DB-level skip/limit ──
      if (!search) {
        const pageStaff = await svc.entities.StaffMember.filter(
          sFilter, '-created_date', perPage, skip
        );

        // Streaming count
        let total = 0;
        let countSkip = 0;
        const COUNT_BATCH = 1000;
        while (true) {
          const batch = await svc.entities.StaffMember.filter(sFilter, undefined, COUNT_BATCH, countSkip);
          total += batch.length;
          if (!batch.length || batch.length < COUNT_BATCH) break;
          countSkip += COUNT_BATCH;
        }

        const enriched = await enrichStaff(svc, schoolId, pageStaff);
        return Response.json({ staff: enriched, total });
      }

      // ── With search: stream + filter + stop early ──
      const needed = pageNum * perPage;
      const BATCH = 500;
      let streamSkip = 0;
      let matches = [];
      while (true) {
        const batch = await svc.entities.StaffMember.filter(sFilter, '-created_date', BATCH, streamSkip);
        if (!batch.length) break;
        for (const s of batch) {
          if ((s.full_name || '').toLowerCase().includes(search) ||
              (s.email || '').toLowerCase().includes(search)) {
            matches.push(s);
          }
        }
        if (matches.length > needed || batch.length < BATCH) break;
        streamSkip += BATCH;
      }

      const total = matches.length;
      const pageStaff = matches.slice(skip, skip + perPage);
      const enriched = await enrichStaff(svc, schoolId, pageStaff);
      return Response.json({ staff: enriched, total });
    }

    // ── EXPORT: all staff with resolved names + passwords (CSV) ──────────
    if (action === 'export') {
      const BATCH = 1000;
      let skip = 0;
      let all = [];
      while (true) {
        const batch = await svc.entities.StaffMember.filter(
          { school_id: schoolId }, '-created_date', BATCH, skip
        );
        all = all.concat(batch);
        if (!batch.length || batch.length < BATCH) break;
        skip += BATCH;
      }

      const [departments, classes, schoolUsers] = await Promise.all([
        svc.entities.Department.filter({ school_id: schoolId }),
        svc.entities.Class.filter({ school_id: schoolId }),
        svc.entities.SchoolUser.filter({ school_id: schoolId, role: 'staff' }),
      ]);

      const deptMap = {};
      for (const d of departments) deptMap[d.id] = d.name;
      const classMap = {};
      for (const c of classes) classMap[c.class_teacher_id] = c.section_letter ? `${c.name} ${c.section_letter}` : c.name;
      const userMap = {};
      for (const u of schoolUsers) userMap[u.id] = u;

      const rows = all.map(function(s) {
        return {
          full_name: s.full_name || '',
          email: s.email || '',
          department: s.department_id ? (deptMap[s.department_id] || '') : '',
          assigned_class: classMap[s.id] || '',
          password: (userMap[s.user_id] && userMap[s.user_id].password) || '',
        };
      });

      return Response.json({ rows });
    }

    // ── CREATE: SchoolUser + StaffMember, school_id forced server-side ──
    if (action === 'create') {
      const { full_name, username, department_id, branch_id, password, gmail } = body;
      if (!full_name || !String(full_name).trim() || !username || !String(username).trim() || !password) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }
      if (String(password).length < 6) {
        return Response.json({ error: 'Password must be at least 6 characters' }, { status: 400 });
      }
      const loginId = buildLoginId(username, schoolIdentifier);
      if (!loginId) return Response.json({ error: 'Invalid username' }, { status: 400 });

      // Global uniqueness (login_id) across ALL schools.
      const dup = await svc.entities.SchoolUser.filter(
        { login_id: { $in: [loginId, loginId.toLowerCase()] } }, undefined, 1, 0
      );
      if (dup && dup.length) {
        return Response.json({ error: 'This email is already registered on the platform' }, { status: 409 });
      }

      // Resolve + verify branch (server-side) for multi-branch schools.
      let resolvedBranchId = null;
      if (admin.has_branches && branch_id) {
        const branches = await svc.entities.Branch.filter({ id: branch_id, school_id: schoolId });
        if (!branches.length) {
          return Response.json({ error: 'Selected branch does not belong to your school' }, { status: 400 });
        }
        resolvedBranchId = branches[0].id;
      }

      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash(String(password), salt);
      const user = await svc.entities.SchoolUser.create({
        login_id: loginId, password: hash, role: 'staff',
        full_name: String(full_name).trim(), school_id: schoolId,
      });

      // Sync to LoginCredential so the staff member can log in without backend functions
      waitUntil(svc.entities.LoginCredential.create({
        login_id: loginId, password_hash: hash, school_id: schoolId,
        role: 'staff', account_status: 'active',
      }).then(cred => syncToSupabase('LoginCredential', 'insert', cred)).catch(() => {}));

      const staffData = {
        user_id: user.id, full_name: String(full_name).trim(),
        email: loginId, school_id: schoolId,
      };
      if (gmail && String(gmail).trim()) staffData.gmail = String(gmail).trim();
      if (department_id) staffData.department_id = department_id;
      if (resolvedBranchId) staffData.branch_id = resolvedBranchId;

      const staff = await svc.entities.StaffMember.create(staffData);
      await syncToSupabase('SchoolUser', 'insert', user);
      await syncToSupabase('StaffMember', 'insert', staff);
      return Response.json({ staff, user: { id: user.id }, login_id: loginId });
    }

    // ── UPDATE: verify ownership, strip tenant fields, class reassign ─────
    if (action === 'update') {
      const { staff_id, data, assigned_class_id, new_password } = body;
      if (!staff_id || !data) return Response.json({ error: 'Missing staff_id or data' }, { status: 400 });
      const existing = await svc.entities.StaffMember.filter({ id: staff_id, school_id: schoolId });
      if (!existing.length) return Response.json({ error: 'Staff not found in your school' }, { status: 404 });
      const prev = existing[0];

      // Email change → recheck global uniqueness + update SchoolUser.login_id.
      if (data.email && data.email !== prev.email) {
        const newLogin = String(data.email).toLowerCase();
        const conflicts = await svc.entities.SchoolUser.filter({ login_id: { $in: [newLogin, data.email] } });
        const conflict = conflicts && conflicts.find(function (c) { return c.id !== prev.user_id; });
        if (conflict) return Response.json({ error: 'This email is already in use' }, { status: 409 });
        await svc.entities.SchoolUser.update(prev.user_id, { login_id: newLogin });
        await syncToSupabase('SchoolUser', 'update', { id: prev.user_id, login_id: newLogin });
      }

      if (new_password && String(new_password).length > 0) {
        const salt = await bcrypt.genSalt(10);
        const pwHash = await bcrypt.hash(String(new_password), salt);
        await svc.entities.SchoolUser.update(prev.user_id, { password: pwHash });
        await syncToSupabase('SchoolUser', 'update', { id: prev.user_id, password: pwHash });
        // Sync new password to LoginCredential
        const suRec = await svc.entities.SchoolUser.filter({ id: prev.user_id }, undefined, 1, 0);
        if (suRec?.[0]?.login_id) {
          waitUntil(svc.entities.LoginCredential.filter({ login_id: suRec[0].login_id }).then(creds => {
            if (creds?.[0]) return svc.entities.LoginCredential.update(creds[0].id, { password_hash: pwHash }).then(() => syncToSupabase('LoginCredential', 'update', { id: creds[0].id, password_hash: pwHash }));
            return svc.entities.LoginCredential.create({ login_id: suRec[0].login_id, password_hash: pwHash, school_id: schoolId, role: 'staff', account_status: 'active' }).then(cred => syncToSupabase('LoginCredential', 'insert', cred));
          }).catch(() => {}));
        }
      }

      const updateData = Object.assign({}, data);
      delete updateData.school_id;
      delete updateData.branch_id;
      delete updateData.user_id;
      await svc.entities.StaffMember.update(staff_id, updateData);
      await syncToSupabase('StaffMember', 'update', { id: staff_id, ...updateData });

      // Class-teacher reassignment (all classes school-verified).
      if (assigned_class_id !== undefined) {
        const freshClasses = await svc.entities.Class.filter({ school_id: schoolId });
        for (const cls of freshClasses.filter(c => c.class_teacher_id === staff_id)) {
          await svc.entities.Class.update(cls.id, { class_teacher_id: null });
        }
        if (assigned_class_id && assigned_class_id !== 'none') {
          const newCls = freshClasses.find(c => c.id === assigned_class_id);
          if (newCls) await svc.entities.Class.update(assigned_class_id, { class_teacher_id: staff_id });
        }
      }
      return Response.json({ success: true });
    }

    // ── DELETE: verify ownership, unassign classes, delete login user ─────
    if (action === 'delete') {
      const { staff_id } = body;
      if (!staff_id) return Response.json({ error: 'Missing staff_id' }, { status: 400 });
      const existing = await svc.entities.StaffMember.filter({ id: staff_id, school_id: schoolId });
      if (!existing.length) return Response.json({ error: 'Staff not found in your school' }, { status: 404 });
      const classes = await svc.entities.Class.filter({ class_teacher_id: staff_id, school_id: schoolId });
      for (const cls of classes) await svc.entities.Class.update(cls.id, { class_teacher_id: null });
      await svc.entities.StaffMember.delete(staff_id);
      await syncToSupabase('StaffMember', 'delete', { id: staff_id });
      if (existing[0].user_id) {
        const suRecs = await svc.entities.SchoolUser.filter({ id: existing[0].user_id }, undefined, 1, 0);
        const loginId = suRecs?.[0]?.login_id || String(existing[0].email || '').toLowerCase();
        await svc.entities.SchoolUser.delete(existing[0].user_id);
        await syncToSupabase('SchoolUser', 'delete', { id: existing[0].user_id });
        if (loginId) {
          waitUntil(deleteByLoginId('LoginCredential', loginId));
          waitUntil(deleteByLoginId('LoginIndex', loginId));
        }
      }
      return Response.json({ success: true });
    }

    // ── SET ACCOUNT STATUS: verify the SchoolUser belongs to this school ─
    if (action === 'set_account_status') {
      const { user_id, status } = body;
      if (!user_id || !status) return Response.json({ error: 'Missing user_id or status' }, { status: 400 });
      const users = await svc.entities.SchoolUser.filter({ id: user_id, school_id: schoolId });
      if (!users.length) return Response.json({ error: 'Account not found in your school' }, { status: 404 });
      await svc.entities.SchoolUser.update(user_id, { account_status: status });
      await syncToSupabase('SchoolUser', 'update', { id: user_id, account_status: status });
      return Response.json({ success: true });
    }

    // ── BULK CREATE: CSV import (synchronous — for small imports) ──────
    // For large imports (100+ rows), use the 'enqueue' action which creates
    // an ImportJob processed by the background importProcessor worker.
    if (action === 'bulk_create') {
      const { rows } = body;
      if (!Array.isArray(rows) || !rows.length) {
        return Response.json({ error: 'No rows provided' }, { status: 400 });
      }
      const result = await executeStaffBulkCreate(svc, schoolId, schoolIdentifier, admin, rows);
      return Response.json(result);
    }

    // ── ENQUEUE: create a background ImportJob for large CSV imports ───
    // Returns immediately with a job_id.  The importProcessor worker picks
    // up the job and executes it with controlled concurrency, so 100+ schools
    // importing 1000+ rows at the same time won't time out.
    if (action === 'enqueue') {
      const { rows } = body;
      if (!Array.isArray(rows) || !rows.length) {
        return Response.json({ error: 'No rows provided' }, { status: 400 });
      }
      const job = await svc.entities.ImportJob.create({
        school_id: schoolId,
        module: 'staff',
        status: 'pending',
        admin_user_id: admin_user_id,
        school_identifier: schoolIdentifier,
        total_rows: rows.length,
        payload: { rows },
        created_time: new Date().toISOString(),
      });
      return Response.json({ job_id: job.id, total_rows: rows.length });
    }

    // ── JOB STATUS: poll an ImportJob by id (school-scoped) ────────────
    if (action === 'job_status') {
      const { job_id } = body;
      if (!job_id) return Response.json({ error: 'Missing job_id' }, { status: 400 });
      try {
        const jobs = await svc.entities.ImportJob.filter({ id: job_id, school_id: schoolId }, undefined, 1, 0);
        if (!jobs || !jobs.length) return Response.json({ error: 'Job not found' }, { status: 404 });
        return Response.json({ job: jobs[0] });
      } catch (e) {
        return Response.json({ error: 'Job not found' }, { status: 404 });
      }
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}

// Resolve department names, assigned class names, and user account status
// for a page of staff records — used by list_paginated.
async function enrichStaff(svc, schoolId, staffList) {
  if (!staffList.length) return [];
  const staffIds = staffList.map(function(s) { return s.id; });
  const userIds = staffList.map(function(s) { return s.user_id; }).filter(Boolean);
  const deptIds = staffList.map(function(s) { return s.department_id; }).filter(Boolean);

  const [classes, users, departments] = await Promise.all([
    svc.entities.Class.filter({ school_id: schoolId, class_teacher_id: { $in: staffIds } }),
    userIds.length ? svc.entities.SchoolUser.filter({ id: { $in: userIds }, school_id: schoolId }) : [],
    deptIds.length ? svc.entities.Department.filter({ id: { $in: deptIds }, school_id: schoolId }) : [],
  ]);

  const deptMap = {};
  for (const d of departments) deptMap[d.id] = d.name;
  const classMap = {};
  for (const c of classes) classMap[c.class_teacher_id] = c.section_letter ? `${c.name} ${c.section_letter}` : c.name;
  const userMap = {};
  for (const u of users) userMap[u.id] = u.account_status || 'active';

  return staffList.map(function(s) {
    return Object.assign({}, s, {
      department_name: s.department_id ? (deptMap[s.department_id] || '') : '',
      assigned_class_name: classMap[s.id] || '',
      user_account_status: userMap[s.user_id] || 'active',
    });
  });
}