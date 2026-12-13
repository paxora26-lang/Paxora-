import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import bcrypt from 'npm:bcryptjs@2.4.3';
import { verifyAdmin } from '../../shared/schoolAuth.ts';
import { waitUntil } from "base44:runtime";
import { syncToSupabase, deleteByLoginId } from "../../shared/supabaseSync.ts";
import { executeParentBulkCreate } from '../../shared/bulkParentImport.ts';

// ─────────────────────────────────────────────────────────────────────────
// SERVER-VERIFIED PARENT CRUD  (multi-tenant safe)
//
// school_id resolved SERVER-SIDE from the verified admin and forced onto
// every read/write.  Linked student_ids are verified to belong to the
// caller's school before any create/update — a parent can never be linked
// to another school's students.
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
    // Returns only the current page of parents + total count + resolved
    // student names + user account status, so the browser never downloads
    // the full parent list.
    if (action === 'list_paginated') {
      const pageNum = Math.max(1, Number(body.page) || 1);
      const perPage = Math.min(100, Math.max(1, Number(body.per_page) || 20));
      const search = String(body.search || '').toLowerCase();

      const sFilter = { school_id: schoolId };
      const skip = (pageNum - 1) * perPage;

      // ── No search: DB-level skip/limit ──
      if (!search) {
        const pageParents = await svc.entities.Parent.filter(
          sFilter, '-created_date', perPage, skip
        );

        // Streaming count
        let total = 0;
        let countSkip = 0;
        const COUNT_BATCH = 1000;
        while (true) {
          const batch = await svc.entities.Parent.filter(sFilter, undefined, COUNT_BATCH, countSkip);
          total += batch.length;
          if (!batch.length || batch.length < COUNT_BATCH) break;
          countSkip += COUNT_BATCH;
        }

        const enriched = await enrichParents(svc, schoolId, pageParents);
        return Response.json({ parents: enriched, total });
      }

      // ── With search: stream + filter + stop early ──
      const needed = pageNum * perPage;
      const BATCH = 500;
      let streamSkip = 0;
      let matches = [];
      while (true) {
        const batch = await svc.entities.Parent.filter(sFilter, '-created_date', BATCH, streamSkip);
        if (!batch.length) break;
        for (const p of batch) {
          if ((p.full_name || '').toLowerCase().includes(search) ||
              (p.email || '').toLowerCase().includes(search) ||
              (p.phone || '').includes(search)) {
            matches.push(p);
          }
        }
        if (matches.length > needed || batch.length < BATCH) break;
        streamSkip += BATCH;
      }

      const total = matches.length;
      const pageParents = matches.slice(skip, skip + perPage);
      const enriched = await enrichParents(svc, schoolId, pageParents);
      return Response.json({ parents: enriched, total });
    }

    // ── EXPORT: all parents with resolved student names + passwords (CSV) ─
    if (action === 'export') {
      const BATCH = 1000;
      let skip = 0;
      let all = [];
      while (true) {
        const batch = await svc.entities.Parent.filter(
          { school_id: schoolId }, '-created_date', BATCH, skip
        );
        all = all.concat(batch);
        if (!batch.length || batch.length < BATCH) break;
        skip += BATCH;
      }

      const [students, schoolUsers] = await Promise.all([
        svc.entities.Student.filter({ school_id: schoolId }),
        svc.entities.SchoolUser.filter({ school_id: schoolId, role: 'parent' }),
      ]);

      const studentMap = {};
      for (const s of students) studentMap[s.id] = s;
      const userMap = {};
      for (const u of schoolUsers) userMap[u.id] = u;

      const rows = all.map(function(p) {
        const u = userMap[p.user_id];
        const admNumbers = (p.student_ids || [])
          .map(function(id) { return studentMap[id] && studentMap[id].admission_number; })
          .filter(Boolean)
          .join('|');
        return {
          full_name: p.full_name || '',
          email: p.email || '',
          phone: p.phone || '',
          student_admission_numbers: admNumbers,
          password: (u && u.password) || '',
        };
      });

      return Response.json({ rows });
    }

    // ── CREATE: SchoolUser + Parent, school_id + branch forced server-side ─
    if (action === 'create') {
      const { full_name, username, phone, password, student_ids, gmail } = body;
      if (!full_name || !String(full_name).trim() || !username || !String(username).trim() || !password) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }
      if (String(password).length < 6) {
        return Response.json({ error: 'Password must be at least 6 characters' }, { status: 400 });
      }
      const loginId = buildLoginId(username, schoolIdentifier);
      if (!loginId) return Response.json({ error: 'Invalid username' }, { status: 400 });

      const dup = await svc.entities.SchoolUser.filter(
        { login_id: { $in: [loginId, loginId.toLowerCase()] } }, undefined, 1, 0
      );
      if (dup && dup.length) {
        return Response.json({ error: 'This email is already registered on the platform' }, { status: 409 });
      }

      // Resolve branch from the first linked student (verified to belong to
      // this school), or the school's default branch for non-branch schools.
      let resolvedBranchId = null;
      if (student_ids && student_ids.length) {
        const validStudents = await svc.entities.Student.filter({ id: { $in: student_ids }, school_id: schoolId });
        if (validStudents.length !== student_ids.length) {
          return Response.json({ error: 'One or more linked students do not belong to your school' }, { status: 400 });
        }
        resolvedBranchId = validStudents[0].branch_id || null;
      }
      if (!resolvedBranchId && !admin.has_branches) {
        const defaults = await svc.entities.Branch.filter({ school_id: schoolId, is_default: true });
        resolvedBranchId = (defaults && defaults[0] && defaults[0].id) || null;
      }
      if (admin.has_branches && !resolvedBranchId) {
        return Response.json({ error: 'Cannot create parent: no branch could be determined' }, { status: 400 });
      }

      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash(String(password), salt);
      const user = await svc.entities.SchoolUser.create({
        login_id: loginId, password: hash, role: 'parent',
        full_name: String(full_name).trim(), school_id: schoolId,
      });

      // Sync to LoginCredential so the parent can log in without backend functions
      waitUntil(svc.entities.LoginCredential.create({
        login_id: loginId, password_hash: hash, school_id: schoolId,
        role: 'parent', account_status: 'active',
      }).then(cred => syncToSupabase('LoginCredential', 'insert', cred)).catch(() => {}));

      const parentData = {
        user_id: user.id, full_name: String(full_name).trim(),
        email: loginId, student_ids: student_ids || [], school_id: schoolId,
      };
      if (gmail && String(gmail).trim()) parentData.gmail = String(gmail).trim();
      if (resolvedBranchId) parentData.branch_id = resolvedBranchId;
      if (phone && String(phone).trim()) parentData.phone = String(phone).trim();

      const parent = await svc.entities.Parent.create(parentData);
      await syncToSupabase('SchoolUser', 'insert', user);
      await syncToSupabase('Parent', 'insert', parent);
      return Response.json({ parent, user: { id: user.id }, login_id: loginId });
    }

    // ── UPDATE: verify ownership, verify student_ids, strip tenant fields ──
    if (action === 'update') {
      const { parent_id, data } = body;
      if (!parent_id || !data) return Response.json({ error: 'Missing parent_id or data' }, { status: 400 });
      const existing = await svc.entities.Parent.filter({ id: parent_id, school_id: schoolId });
      if (!existing.length) return Response.json({ error: 'Parent not found in your school' }, { status: 404 });
      const prev = existing[0];

      if (data.email && data.email !== prev.email) {
        const newLogin = String(data.email).toLowerCase();
        const conflicts = await svc.entities.SchoolUser.filter({ login_id: { $in: [newLogin, data.email] } });
        const conflict = conflicts && conflicts.find(function (c) { return c.id !== prev.user_id; });
        if (conflict) return Response.json({ error: 'This email is already in use' }, { status: 409 });
        await svc.entities.SchoolUser.update(prev.user_id, { login_id: newLogin });
        await syncToSupabase('SchoolUser', 'update', { id: prev.user_id, login_id: newLogin });
      }

      if (Array.isArray(data.student_ids) && data.student_ids.length) {
        const validStudents = await svc.entities.Student.filter({ id: { $in: data.student_ids }, school_id: schoolId });
        if (validStudents.length !== data.student_ids.length) {
          return Response.json({ error: 'One or more linked students do not belong to your school' }, { status: 400 });
        }
      }

      const updateData = Object.assign({}, data);
      delete updateData.school_id;
      delete updateData.branch_id;
      delete updateData.user_id;
      await svc.entities.Parent.update(parent_id, updateData);
      await syncToSupabase('Parent', 'update', { id: parent_id, ...updateData });
      return Response.json({ success: true });
    }

    // ── DELETE: verify ownership, delete parent + login user ──────────────
    if (action === 'delete') {
      const { parent_id } = body;
      if (!parent_id) return Response.json({ error: 'Missing parent_id' }, { status: 400 });
      const existing = await svc.entities.Parent.filter({ id: parent_id, school_id: schoolId });
      if (!existing.length) return Response.json({ error: 'Parent not found in your school' }, { status: 404 });
      await svc.entities.Parent.delete(parent_id);
      await syncToSupabase('Parent', 'delete', { id: parent_id });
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
      const result = await executeParentBulkCreate(svc, schoolId, schoolIdentifier, admin, rows);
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
        module: 'parents',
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

// Resolve student names and user account status for a page of parent
// records — used by list_paginated.
async function enrichParents(svc, schoolId, parentList) {
  if (!parentList.length) return [];
  const userIds = parentList.map(function(p) { return p.user_id; }).filter(Boolean);
  const allStudentIds = [];
  for (const p of parentList) {
    if (p.student_ids) for (const id of p.student_ids) allStudentIds.push(id);
  }
  const uniqueStudentIds = Array.from(new Set(allStudentIds));

  const [users, students] = await Promise.all([
    userIds.length ? svc.entities.SchoolUser.filter({ id: { $in: userIds }, school_id: schoolId }) : [],
    uniqueStudentIds.length ? svc.entities.Student.filter({ id: { $in: uniqueStudentIds }, school_id: schoolId }) : [],
  ]);

  const studentMap = {};
  for (const s of students) studentMap[s.id] = s;
  const userMap = {};
  for (const u of users) userMap[u.id] = u.account_status || 'active';

  return parentList.map(function(p) {
    const studentNames = (p.student_ids || [])
      .map(function(id) { return studentMap[id] && studentMap[id].full_name; })
      .filter(Boolean);
    return Object.assign({}, p, {
      student_names: studentNames,
      user_account_status: userMap[p.user_id] || 'active',
    });
  });
}