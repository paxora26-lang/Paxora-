import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import bcrypt from 'npm:bcryptjs@2.4.3';
import { verifyAdmin, generateAdmissionNumber } from '../../shared/schoolAuth.ts';
import { waitUntil } from "base44:runtime";
import { syncToSupabase, deleteByLoginId } from "../../shared/supabaseSync.ts";
import { executeStudentBulkCreate } from '../../shared/bulkStudentImport.ts';

// ─────────────────────────────────────────────────────────────────────────
// SERVER-VERIFIED STUDENT CRUD  (multi-tenant safe)
//
// school_id is resolved SERVER-SIDE from the verified admin's own
// SchoolUser record and forced onto every read/write — the browser can
// never supply, override, or leak it across schools.  Admission numbers +
// login IDs are generated and uniqueness-checked server-side to eliminate
// the check-then-create race that breaks under concurrent bulk imports.
//
// Actions: list | create | update | delete | set_account_status
// Pattern mirrors feesData / manageRewards (the existing server-verified paths).
// ─────────────────────────────────────────────────────────────────────────

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;
    const body = await req.json();
    const { action, admin_user_id } = body;

    const admin = await verifyAdmin(svc, admin_user_id);
    if (!admin) {
      return Response.json({ error: 'Admin access required' }, { status: 403 });
    }
    const schoolId = admin.school_id;
    const schoolIdentifier = admin.school_identifier || '';

    // ── LIST: every student in this school (paginated server-side) ──────
    if (action === 'list') {
      const BATCH = 1000;
      let skip = 0;
      let all = [];
      while (true) {
        const page = await svc.entities.Student.filter(
          { school_id: schoolId }, '-created_date', BATCH, skip
        );
        all = all.concat(page);
        if (!page.length || page.length < BATCH) break;
        skip += BATCH;
      }
      return Response.json({ students: all });
    }

    // ── LIST PAGINATED: DB-level skip/limit + streaming search ──────────
    // No search: downloads only the current page (perPage records) from the
    // DB using skip/limit — not the entire student body.  Count is a
    // lightweight streaming query (no sort).
    // With search: streams batches and filters in memory, stopping early
    // once enough matches are found for the requested page.
    if (action === 'list_paginated') {
      const pageNum = Math.max(1, Number(body.page) || 1);
      const perPage = Math.min(100, Math.max(1, Number(body.per_page) || 20));
      const search = String(body.search || '').toLowerCase();
      const classId = body.class_id || null;

      const sFilter = { school_id: schoolId };
      if (classId) sFilter.class_id = classId;

      const skip = (pageNum - 1) * perPage;

      // ── No search: DB-level skip/limit for page data ──
      if (!search) {
        const pageStudents = await svc.entities.Student.filter(
          sFilter, '-created_date', perPage, skip
        );

        // Streaming count (unsorted, lighter than fetching all sorted records)
        let total = 0;
        let countSkip = 0;
        const COUNT_BATCH = 1000;
        while (true) {
          const batch = await svc.entities.Student.filter(sFilter, undefined, COUNT_BATCH, countSkip);
          total += batch.length;
          if (!batch.length || batch.length < COUNT_BATCH) break;
          countSkip += COUNT_BATCH;
        }

        // Fetch SchoolUsers for just the current page
        const userIds = pageStudents.map(function(s) { return s.user_id; }).filter(Boolean);
        let userStatusMap = {};
        if (userIds.length > 0) {
          const users = await svc.entities.SchoolUser.filter(
            { id: { $in: userIds }, school_id: schoolId }
          );
          for (const u of users) userStatusMap[u.id] = u.account_status || 'active';
        }

        const studentsWithStatus = pageStudents.map(function(s) {
          return Object.assign({}, s, { user_account_status: userStatusMap[s.user_id] || 'active' });
        });

        return Response.json({ students: studentsWithStatus, total });
      }

      // ── With search: stream batches, filter in memory, stop early ──
      // Accumulate matches until we have enough for the requested page,
      // then stop — avoids downloading all records when the search matches
      // a small subset.
      const needed = pageNum * perPage;
      const BATCH = 500;
      let streamSkip = 0;
      let matches = [];
      while (true) {
        const batch = await svc.entities.Student.filter(sFilter, '-created_date', BATCH, streamSkip);
        if (!batch.length) break;
        for (const s of batch) {
          if ((s.full_name || '').toLowerCase().includes(search) ||
              (s.admission_number || '').toLowerCase().includes(search)) {
            matches.push(s);
          }
        }
        if (matches.length > needed || batch.length < BATCH) break;
        streamSkip += BATCH;
      }

      const total = matches.length;
      const pageStudents = matches.slice(skip, skip + perPage);

      const userIds = pageStudents.map(function(s) { return s.user_id; }).filter(Boolean);
      let userStatusMap = {};
      if (userIds.length > 0) {
        const users = await svc.entities.SchoolUser.filter(
          { id: { $in: userIds }, school_id: schoolId }
        );
        for (const u of users) userStatusMap[u.id] = u.account_status || 'active';
      }

      const studentsWithStatus = pageStudents.map(function(s) {
        return Object.assign({}, s, { user_account_status: userStatusMap[s.user_id] || 'active' });
      });

      return Response.json({ students: studentsWithStatus, total });
    }

    // ── EXPORT: all students with resolved names + passwords (CSV) ────
    // Used by the CSV export button.  Fetches everything server-side so
    // the browser never needs to hold the full student list in memory.
    if (action === 'export') {
      const BATCH = 1000;
      let skip = 0;
      let all = [];
      while (true) {
        const batch = await svc.entities.Student.filter(
          { school_id: schoolId }, '-created_date', BATCH, skip
        );
        all = all.concat(batch);
        if (!batch.length || batch.length < BATCH) break;
        skip += BATCH;
      }

      const [classes, departments, schoolUsers] = await Promise.all([
        svc.entities.Class.filter({ school_id: schoolId }),
        svc.entities.Department.filter({ school_id: schoolId }),
        svc.entities.SchoolUser.filter({ school_id: schoolId, role: 'student' }),
      ]);

      const classMap = {};
      for (const c of classes) classMap[c.id] = c.section_letter ? `${c.name} ${c.section_letter}` : c.name;
      const deptMap = {};
      for (const d of departments) deptMap[d.id] = d.name;
      const userMap = {};
      for (const u of schoolUsers) userMap[u.id] = u;

      const rows = all.map(function(s) {
        return {
          full_name: s.full_name || '',
          admission_number: s.admission_number || '',
          section: s.section || '',
          class_name: classMap[s.class_id] || '',
          department: s.department_id ? (deptMap[s.department_id] || '') : '',
          email: s.email || '',
          password: (userMap[s.user_id] && userMap[s.user_id].password) || '',
        };
      });

      return Response.json({ rows });
    }

    // ── CREATE: SchoolUser + Student, school_id forced server-side ──────
    if (action === 'create') {
      const { full_name, admission_suffix, section, class_id, email, password, branch_id, department_id, passport_url } = body;
      if (!full_name || !admission_suffix || !section || !class_id || !password) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }
      if (String(password).length < 6) {
        return Response.json({ error: 'Password must be at least 6 characters' }, { status: 400 });
      }

      // Resolve branch (server-verified) → branch_id + branch_identifier.
      let resolvedBranchId = null;
      let branchIdentifier = null;
      if (admin.has_branches) {
        if (!branch_id) {
          return Response.json({ error: 'Branch selection is required' }, { status: 400 });
        }
        const branches = await svc.entities.Branch.filter({ id: branch_id, school_id: schoolId });
        if (!branches.length) {
          return Response.json({ error: 'Selected branch does not belong to your school' }, { status: 400 });
        }
        resolvedBranchId = branches[0].id;
        branchIdentifier = branches[0].branch_identifier || '';
      } else {
        const defaults = await svc.entities.Branch.filter({ school_id: schoolId, is_default: true });
        resolvedBranchId = (defaults && defaults[0] && defaults[0].id) || null;
      }

      // Resolve the class's section_letter for the admission number.
      const classRecs = await svc.entities.Class.filter({ id: class_id, school_id: schoolId });
      const classSectionLetter = (classRecs && classRecs[0] && classRecs[0].section_letter) || '';
      const admissionNumber = generateAdmissionNumber(schoolIdentifier, branchIdentifier, admission_suffix, classSectionLetter);
      const loginId = admissionNumber.toLowerCase();

      // Global uniqueness (login_id) — fail-safe across ALL schools.
      // Check both the normalized lowercase form and the as-generated form
      // so legacy mixed-case records are also caught.
      const dupLogin = await svc.entities.SchoolUser.filter(
        { login_id: { $in: [loginId, admissionNumber] } }, undefined, 1, 0
      );
      if (dupLogin && dupLogin.length > 0) {
        return Response.json({ error: 'This admission number is already registered on the platform' }, { status: 409 });
      }
      // Defensive: admission_number must also be globally unique.
      const dupAdm = await svc.entities.Student.filter(
        { admission_number: admissionNumber }, undefined, 1, 0
      );
      if (dupAdm && dupAdm.length > 0) {
        return Response.json({ error: 'This admission number is already in use' }, { status: 409 });
      }

      // Hash password server-side — the browser never sees the hash.
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash(String(password), salt);

      const user = await svc.entities.SchoolUser.create({
        login_id: loginId,
        password: hash,
        role: 'student',
        full_name: String(full_name).trim(),
        school_id: schoolId,
      });

      // Sync to LoginCredential so the student can log in without backend functions
      waitUntil(svc.entities.LoginCredential.create({
        login_id: loginId, password_hash: hash, school_id: schoolId,
        role: 'student', account_status: 'active',
      }).then(cred => syncToSupabase('LoginCredential', 'insert', cred)).catch(() => {}));

      const studentData = {
        user_id: user.id,
        full_name: String(full_name).trim(),
        admission_number: admissionNumber,
        class_id,
        section,
        branch_id: resolvedBranchId,
        school_id: schoolId,
      };
      if (email && String(email).trim()) studentData.email = String(email).trim().toLowerCase();
      if (department_id) studentData.department_id = department_id;
      if (passport_url) studentData.passport_url = passport_url;

      const student = await svc.entities.Student.create(studentData);
      await syncToSupabase('SchoolUser', 'insert', user);
      await syncToSupabase('Student', 'insert', student);
      return Response.json({ student, user: { id: user.id } });
    }

    // ── UPDATE: verify ownership, strip tenant fields, recheck uniqueness ─
    if (action === 'update') {
      const { student_id, data, new_password } = body;
      if (!student_id || !data) {
        return Response.json({ error: 'Missing student_id or data' }, { status: 400 });
      }
      const existing = await svc.entities.Student.filter({ id: student_id, school_id: schoolId });
      if (!existing.length) {
        return Response.json({ error: 'Student not found in your school' }, { status: 404 });
      }
      const prev = existing[0];

      // If the admission number changed, recheck global login uniqueness
      // and update the linked SchoolUser.login_id (server-verified).
      if (data.admission_number && data.admission_number !== prev.admission_number) {
        const newLoginId = String(data.admission_number).toLowerCase();
        const conflicts = await svc.entities.SchoolUser.filter(
          { login_id: { $in: [newLoginId, data.admission_number] } }
        );
        const conflict = conflicts && conflicts.find(function (c) { return c.id !== prev.user_id; });
        if (conflict) {
          return Response.json({ error: 'This admission number is already in use' }, { status: 409 });
        }
        await svc.entities.SchoolUser.update(prev.user_id, { login_id: newLoginId });
        await syncToSupabase('SchoolUser', 'update', { id: prev.user_id, login_id: newLoginId });
      }

      // If a new password was supplied, hash + store it server-side.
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
            return svc.entities.LoginCredential.create({ login_id: suRec[0].login_id, password_hash: pwHash, school_id: schoolId, role: 'student', account_status: 'active' }).then(cred => syncToSupabase('LoginCredential', 'insert', cred));
          }).catch(() => {}));
        }
      }

      // Never allow tenant fields to be overridden via update.
      const updateData = Object.assign({}, data);
      delete updateData.school_id;
      delete updateData.branch_id;
      delete updateData.user_id;
      await svc.entities.Student.update(student_id, updateData);
      await syncToSupabase('Student', 'update', { id: student_id, ...updateData });
      return Response.json({ success: true });
    }

    // ── DELETE: verify ownership before deleting student + login user ────
    if (action === 'delete') {
      const { student_id } = body;
      if (!student_id) return Response.json({ error: 'Missing student_id' }, { status: 400 });
      const existing = await svc.entities.Student.filter({ id: student_id, school_id: schoolId });
      if (!existing.length) {
        return Response.json({ error: 'Student not found in your school' }, { status: 404 });
      }
      await svc.entities.Student.delete(student_id);
      await syncToSupabase('Student', 'delete', { id: student_id });
      if (existing[0].user_id) {
        const suRecs = await svc.entities.SchoolUser.filter({ id: existing[0].user_id }, undefined, 1, 0);
        const loginId = suRecs?.[0]?.login_id || String(existing[0].admission_number || '').toLowerCase();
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
      if (!user_id || !status) {
        return Response.json({ error: 'Missing user_id or status' }, { status: 400 });
      }
      const users = await svc.entities.SchoolUser.filter({ id: user_id, school_id: schoolId, role: 'student' });
      if (!users.length) {
        return Response.json({ error: 'Account not found in your school' }, { status: 404 });
      }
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
      const result = await executeStudentBulkCreate(svc, schoolId, schoolIdentifier, admin, rows);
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
        module: 'students',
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