import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { verifyStaff } from '../../shared/schoolAuth.ts';
import { waitUntil } from "base44:runtime";
import { syncToSupabase } from "../../shared/supabaseSync.ts";

// ─────────────────────────────────────────────────────────────────────────
// SERVER-VERIFIED SCORE WRITES  (multi-tenant safe)
//
// school_id is resolved SERVER-SIDE from the acting user's own SchoolUser
// record and forced onto every score record — the browser can never write
// a score into another school.  Before saving, the target class and every
// referenced student are verified to belong to the caller's school, and
// every updated score id is checked for ownership.
//
// Collapsing a whole class/subject save into ONE request (instead of one
// request per student) is what keeps this path safe under thousands of
// concurrent staff uploading results at the same time.
//
// Action: save_batch | result
// ─────────────────────────────────────────────────────────────────────────

// Paginate a school-scoped filter fully (1000 per page) so the `result`
// action never truncates at scale.
async function paginate(svc, name, filter) {
  const BATCH = 1000;
  let skip = 0;
  let all = [];
  while (true) {
    const page = await svc.entities[name].filter(filter, '-created_date', BATCH, skip);
    all = all.concat(page);
    if (!page.length || page.length < BATCH) break;
    skip += BATCH;
  }
  return all;
}

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;
    const body = await req.json();
    const { action, acting_user_id } = body;

    // Staff OR admin may save scores; verify the account is active and
    // resolve school_id SERVER-SIDE from their own SchoolUser record.
    const actor = await verifyStaff(svc, acting_user_id);
    if (!actor) {
      return Response.json({ error: 'Active school account required' }, { status: 403 });
    }
    const schoolId = actor.school_id;

    if (action === 'save_batch') {
      const { class_id, subject_id, session, term, rows } = body;
      if (!class_id || !subject_id || !session || !term || !Array.isArray(rows)) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }
      if (!rows.length) {
        return Response.json({ success: true, saved: 0 });
      }

      // Verify the target class belongs to this school (cross-tenant guard)
      // and read its branch_id for branch-scoped score records.
      const classes = await svc.entities.Class.filter({ id: class_id, school_id: schoolId });
      if (!classes.length) {
        return Response.json({ error: 'Class not found in your school' }, { status: 404 });
      }
      const branchId = classes[0].branch_id || null;

      // Verify every referenced student belongs to this school — prevents
      // writing scores against another school's student ids.
      const studentIds = rows.map(function (r) { return r.student_id; }).filter(Boolean);
      if (studentIds.length) {
        const validStudents = await svc.entities.Student.filter(
          { id: { $in: studentIds }, school_id: schoolId }
        );
        if (validStudents.length !== new Set(studentIds).size) {
          return Response.json({ error: 'One or more students do not belong to your school' }, { status: 400 });
        }
      }

      const updates = [];
      const creates = [];
      for (const r of rows) {
        const clean = {
          student_id: r.student_id,
          subject_id,
          class_id,
          session,
          term,
          test1: r.test1 == null ? null : Number(r.test1),
          test2: r.test2 == null ? null : Number(r.test2),
          assignment: r.assignment == null ? null : Number(r.assignment),
          exam: r.exam == null ? null : Number(r.exam),
          total: r.total == null ? null : Number(r.total),
          grade: r.grade || null,
          remark: r.remark || null,
        };
        if (r.id) {
          updates.push({ id: r.id, ...clean });
        } else {
          creates.push({ ...clean, school_id: schoolId, branch_id: branchId });
        }
      }

      // Verify every update id belongs to this school before updating.
      if (updates.length) {
        const updateIds = updates.map(function (u) { return u.id; });
        const owned = await svc.entities.Score.filter({ id: { $in: updateIds }, school_id: schoolId });
        if (owned.length !== updateIds.length) {
          return Response.json({ error: 'One or more scores do not belong to your school' }, { status: 400 });
        }
        // Strip immutable tenant fields from each update payload.
        const updatePayloads = updates.map(function (u) {
          const p = Object.assign({}, u);
          delete p.school_id;
          delete p.branch_id;
          return p;
        });
        await svc.entities.Score.bulkUpdate(updatePayloads);
        waitUntil(syncToSupabase('Score', 'bulkUpdate', updatePayloads));
      }

      if (creates.length) {
        const created = await svc.entities.Score.bulkCreate(creates);
        waitUntil(syncToSupabase('Score', 'bulkInsert', created));
      }

      return Response.json({ success: true, saved: rows.length });
    }

    // ── RESULT: one student's scores + class position (server-computed) ──
    // Returns ONLY the student's own scores (with subject names) + their
    // rank — the whole class's scores never travel to each viewer's browser,
    // which is what keeps 10,000 concurrent result views from hammering the
    // DB with full-class reads.
    if (action === 'result') {
      const { student_id, session, term } = body;
      if (!student_id || !session || !term) {
        return Response.json({ error: 'Missing student_id, session or term' }, { status: 400 });
      }
      // Verify the student belongs to this school (cross-tenant guard) and
      // resolve their class for position ranking.
      const students = await svc.entities.Student.filter({ id: student_id, school_id: schoolId }, undefined, 1, 0);
      if (!students.length) {
        return Response.json({ error: 'Student not found in your school' }, { status: 404 });
      }

      // The student's own scores for this session/term (school-scoped).
      const myScores = await paginate(svc, 'Score', { student_id, session, term, school_id: schoolId });

      // Derive the class the student was in when these scores were recorded.
      // Each Score stores the class_id at the time of entry, so a promoted
      // student's historical report sheet (e.g. JSS3 results viewed after
      // promotion to SS1) shows the correct former class and is ranked
      // against the correct former classmates — not their current class.
      const historicalClassId = myScores.length > 0 ? myScores[0].class_id : students[0].class_id;

      // Subjects (school-scoped) to resolve subject names server-side.
      const subjects = await paginate(svc, 'Subject', { school_id: schoolId });
      const subjectMap = {};
      for (const s of subjects) subjectMap[s.id] = s.name;
      const scores = myScores.map(function (sc) {
        return Object.assign({}, sc, { subjectName: subjectMap[sc.subject_id] || 'Unknown' });
      });

      // Position: rank by total among classmates in the HISTORICAL class
      // (the class the student was in when the scores were recorded).
      let position = null;
      if (historicalClassId) {
        const classScores = await paginate(svc, 'Score', { class_id: historicalClassId, session, term, school_id: schoolId });
        const totals = {};
        for (const sc of classScores) {
          const sid = sc.student_id;
          if (!totals[sid]) totals[sid] = 0;
          totals[sid] += (sc.total || 0);
        }
        delete totals[student_id]; // exclude self
        const myTotal = scores.reduce(function (sum, r) { return sum + (r.total || 0); }, 0);
        let rank = 1;
        for (const t of Object.values(totals)) {
          if (t > myTotal) rank++;
        }
        position = rank;
      }

      return Response.json({ scores, position, class_id: historicalClassId });
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}