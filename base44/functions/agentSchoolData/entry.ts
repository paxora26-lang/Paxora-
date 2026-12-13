import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { ENTITY_TABLE_MAP } from "../../shared/supabaseSync.ts";
import { readTable, patchRow, insertRow } from "../../shared/postgrest.ts";

// ─────────────────────────────────────────────────────────────────────────
// AGENT SCHOOL DATA — Supabase-direct data access for the SuperAgent.
//
// The SuperAgent has no SchoolUser session, so it cannot use supabaseRead
// (which verifies a SchoolUser).  Instead it locks in by school_identifier;
// this function resolves that to the school's Supabase id and FORCES it
// onto every query — the agent can never read or write another school's
// data, and it never depends on Base44's flaky secondary storage.
//
// Actions:
//   read              — { entity, filter, sort, limit, skip } → { records }
//   set_account_status — { user_id, status } → updates SchoolUser + syncs
//                        linked student/parent account
//   update            — { entity, id, data } → updates a school-owned row
//   create            — { entity, data }      → inserts a school-owned row
//
// Every call MUST include school_identifier (the locked school's short
// code, e.g. "ACHS").  The function resolves it to the Supabase school id
// once (cached) and auto-injects school_id into every query.
// ─────────────────────────────────────────────────────────────────────────

// identifier → Supabase school id (per-instance cache; resolves once per school)
const SCHOOL_ID_CACHE = new Map<string, string>();

const READ_ENTITIES = new Set([
  'School', 'Student', 'Score', 'Attendance', 'Payment', 'Class', 'Subject',
  'SchoolUser', 'Parent', 'StaffMember', 'Session', 'Department', 'Message',
  'NotificationJob', 'SchoolAIConfig', 'CbtExam', 'CbtSubmission',
  'SystemLog', 'ParentNotification',
]);

const UPDATE_ENTITIES = new Set(['Student', 'Parent', 'Message', 'Payment']);
const CREATE_ENTITIES = new Set(['Message', 'Payment']);

async function resolveSchoolId(identifier: string): Promise<string | null> {
  if (!identifier) return null;
  const cached = SCHOOL_ID_CACHE.get(identifier);
  if (cached) return cached;
  const rows = await readTable('school', { school_identifier: identifier }, undefined, 1, 0);
  if (!rows || !rows.length) return null;
  SCHOOL_ID_CACHE.set(identifier, rows[0].id);
  return rows[0].id;
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;
    const body = await req.json().catch(() => ({}));
    const { action, school_identifier, entity, filter = {}, sort, limit, skip } = body;

    if (!school_identifier) {
      return Response.json({ error: 'school_identifier is required' }, { status: 400 });
    }
    const schoolId = await resolveSchoolId(school_identifier);
    if (!schoolId) {
      return Response.json({ error: `School not found for identifier: ${school_identifier}` }, { status: 404 });
    }

    // ── AI ENABLED GATE ───────────────────────────────────────────────
    // The SuperAdmin's "Enable AI" action is the single key that unlocks
    // external SuperAgent access.  Until ai_enabled is true on the
    // school's SchoolAIConfig, no data is returned — even if the agent
    // knows the school_identifier.  This keeps the in-app academic_coach
    // and any external SuperAgent behind the same gate.
    const configRows = await readTable('school_ai_config', { school_id: schoolId }, undefined, 1, 0);
    if (!configRows.length || !configRows[0].ai_enabled) {
      return Response.json(
        { error: 'AI is not enabled for this school. Enable it in SuperAdmin → AI Management first.' },
        { status: 403 }
      );
    }

    // ── READ ──────────────────────────────────────────────────────────
    if (action === 'read') {
      if (!entity || !READ_ENTITIES.has(entity)) {
        return Response.json({ error: `Entity not allowed: ${entity}` }, { status: 400 });
      }
      const table = ENTITY_TABLE_MAP[entity];
      if (!table) return Response.json({ error: `Unknown entity: ${entity}` }, { status: 400 });

      const f: Record<string, any> = { ...(filter || {}) };
      if (entity === 'School') {
        // School is the tenant root — scope by identifier, not school_id.
        f.school_identifier = school_identifier;
      } else {
        // Force tenant isolation on every school-scoped entity.
        f.school_id = schoolId;
      }
      const records = await readTable(table, f, sort, limit, skip);
      return Response.json({ records });
    }

    // ── SET ACCOUNT STATUS (suspend / disable / reactivate) ───────────
    if (action === 'set_account_status') {
      const { user_id, status } = body;
      if (!user_id || !status) {
        return Response.json({ error: 'user_id and status are required' }, { status: 400 });
      }
      if (!['active', 'suspended', 'disabled'].includes(status)) {
        return Response.json({ error: 'invalid status' }, { status: 400 });
      }
      // Verify the SchoolUser belongs to the locked school.
      const users = await readTable('school_user', { id: user_id, school_id: schoolId }, undefined, 1, 0);
      if (!users.length) {
        return Response.json({ error: 'Account not found in this school' }, { status: 404 });
      }
      const target = users[0];
      await patchRow('school_user', user_id, { account_status: status });
      try { await svc.entities.SchoolUser.update(user_id, { account_status: status }); } catch { /* base44 backup best-effort */ }

      const synced: string[] = [];

      // Student ↔ Parent sync.  The link lives on the Parent record as
      // student_ids (array).  We fetch the school's parents and filter in
      // memory — a school has at most a few thousand parents, and this
      // runs only on explicit account-status actions.
      if (target.role === 'student') {
        const studs = await readTable('student', { user_id, school_id: schoolId }, undefined, 1, 0);
        const student = studs[0];
        if (student) {
          const parents = await readTable('parent', { school_id: schoolId }, undefined, 5000, 0);
          for (const p of parents) {
            const ids: string[] = Array.isArray(p.student_ids) ? p.student_ids : [];
            if (ids.includes(student.id) && p.user_id && p.user_id !== user_id) {
              await patchRow('school_user', p.user_id, { account_status: status });
              try { await svc.entities.SchoolUser.update(p.user_id, { account_status: status }); } catch { /* ignore */ }
              synced.push(p.user_id);
            }
          }
        }
      } else if (target.role === 'parent') {
        const parents = await readTable('parent', { user_id, school_id: schoolId }, undefined, 1, 0);
        const parent = parents[0];
        const ids: string[] = parent && Array.isArray(parent.student_ids) ? parent.student_ids : [];
        for (const sid of ids) {
          const studs = await readTable('student', { id: sid, school_id: schoolId }, undefined, 1, 0);
          if (studs[0] && studs[0].user_id && studs[0].user_id !== user_id) {
            await patchRow('school_user', studs[0].user_id, { account_status: status });
            try { await svc.entities.SchoolUser.update(studs[0].user_id, { account_status: status }); } catch { /* ignore */ }
            synced.push(studs[0].user_id);
          }
        }
      }

      return Response.json({ success: true, updated_user_id: user_id, status, synced });
    }

    // ── UPDATE (school-owned row) ──────────────────────────────────────
    if (action === 'update') {
      const { id, data } = body;
      if (!entity || !UPDATE_ENTITIES.has(entity)) {
        return Response.json({ error: `Entity not allowed for update: ${entity}` }, { status: 400 });
      }
      if (!id || !data) {
        return Response.json({ error: 'id and data are required' }, { status: 400 });
      }
      const table = ENTITY_TABLE_MAP[entity];
      if (!table) return Response.json({ error: `Unknown entity: ${entity}` }, { status: 400 });

      // Verify ownership: the row must belong to the locked school.
      const existing = await readTable(table, { id, school_id: schoolId }, undefined, 1, 0);
      if (!existing.length) {
        return Response.json({ error: 'Record not found in this school' }, { status: 404 });
      }

      // Never allow tenant fields to be overridden via update.
      const clean: Record<string, any> = { ...data };
      delete clean.id;
      delete clean.school_id;
      await patchRow(table, id, clean);
      try { await svc.entities[entity].update(id, clean); } catch { /* base44 backup best-effort */ }
      return Response.json({ success: true });
    }

    // ── CREATE (school-owned row) ──────────────────────────────────────
    if (action === 'create') {
      const { data } = body;
      if (!entity || !CREATE_ENTITIES.has(entity)) {
        return Response.json({ error: `Entity not allowed for create: ${entity}` }, { status: 400 });
      }
      if (!data) {
        return Response.json({ error: 'data is required' }, { status: 400 });
      }
      const table = ENTITY_TABLE_MAP[entity];
      if (!table) return Response.json({ error: `Unknown entity: ${entity}` }, { status: 400 });

      const row: Record<string, any> = { ...data, school_id: schoolId };
      await insertRow(table, row);
      try { await svc.entities[entity].create(row); } catch { /* base44 backup best-effort */ }
      return Response.json({ success: true });
    }

    return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error: any) {
    console.error('[agentSchoolData]', error);
    return Response.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}