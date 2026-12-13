import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from "base44:runtime";
import { ENTITY_TABLE_MAP } from "../../shared/supabaseSync.ts";
import { verifySchoolUser } from "../../shared/schoolAuth.ts";

// ─────────────────────────────────────────────────────────────────────────
// DASHBOARD BATCH READ — single round-trip for ALL portal dashboards.
//
// Supports 4 roles: admin, staff, student, parent.  Each role fires only the
// queries it needs, all in parallel on the server side, so the client sees
// exactly ONE round-trip regardless of portal.
//
// Critical perf fix: the student/parent dashboards previously called listAll()
// on Student, Score, Attendance, etc. — downloading EVERY record in the school
// (multiple paginated round-trips each) just to filter to one person on the
// client.  Under load with 1,000+ students that is catastrophic.  This function
// filters server-side (student_id / user_id) so only the relevant rows are
// transferred.
//
// RELIABILITY: every query falls back to the Base44 entity API (service role)
// when Supabase is down, slow, or returns no data — mirroring supabaseRead.
// This ensures the dashboard NEVER shows zeros when data actually exists.
// ─────────────────────────────────────────────────────────────────────────

// Parse PostgREST extraParams back into a MongoDB-style filter for the Base44
// fallback.  Reconstructs eq and in.() filters; skips order/limit params.
function parseFallbackFilter(extraParams: string[]): Record<string, any> {
  const filter: Record<string, any> = {};
  for (const p of extraParams) {
    if (p.startsWith('order=')) continue;
    const eqMatch = p.match(/^([^=]+)=eq\.(.+)$/);
    if (eqMatch) {
      filter[eqMatch[1]] = decodeURIComponent(eqMatch[2]);
      continue;
    }
    const inMatch = p.match(/^([^=]+)=in\.\((.+)\)$/);
    if (inMatch) {
      const vals = inMatch[2].split(',').map(v =>
        v.trim().replace(/^"|"$/g, '').replace(/""/g, '"')
      );
      filter[inMatch[1]] = { $in: vals };
      continue;
    }
  }
  return filter;
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    const { session_user_id, role } = body;

    // Verify the school user once (cached for 30s via sessionCache).
    const schoolUser = await verifySchoolUser(base44.asServiceRole, session_user_id);
    if (!schoolUser) {
      return Response.json({ error: 'Authentication required' }, { status: 401 });
    }
    const schoolId = schoolUser.school_id;
    if (!schoolId) {
      return Response.json({ error: 'No school associated' }, { status: 403 });
    }

    const supabaseUrl = (secrets.get("SUPABASE_READ_REPLICA_URL") || secrets.get("SUPABASE_URL") || '').replace(/\/rest\/v1\/?$/, '');
    const serviceKey = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      return Response.json({ error: 'Supabase not configured' }, { status: 500 });
    }

    const today = new Date().toISOString().split('T')[0];
    const baseHeaders: Record<string, string> = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Accept: 'application/json',
    };

    // Parse JSONB fields that were stored as strings by the old transformRecord
    // (which JSON.stringify'd objects/arrays before sending to PostgREST).
    // Without this, fields like RewardConfig.bonus_levels or Parent.student_ids
    // come back as strings and crash the frontend (.map / .length on a string).
    function parseJsonStrings(records: any[]): any[] {
      for (const record of records) {
        if (!record || typeof record !== 'object') continue;
        for (const key of Object.keys(record)) {
          const val = record[key];
          if (typeof val === 'string' && val.length > 1 && (val[0] === '{' || val[0] === '[')) {
            try { record[key] = JSON.parse(val); } catch { /* not JSON, keep original */ }
          }
        }
      }
      return records;
    }

    // Fetch an entity with school_id filter.  Tries Supabase first (fast path
    // with Prefer: count=exact for accurate totals), then falls back to the
    // Base44 entity API (service role) if Supabase fails or returns empty.
    // This guarantees the dashboard always loads real data when it exists.
    async function fetchWithCount(
      entity: string,
      extraParams: string[] = [],
      limit: number = 200
    ): Promise<{ data: any[]; total: number }> {
      const table = ENTITY_TABLE_MAP[entity];
      if (!table) return { data: [], total: 0 };

      const params = [`school_id=eq.${schoolId}`, ...extraParams, `limit=${limit}`];
      const url = `${supabaseUrl}/rest/v1/${table}?select=*&${params.join('&')}`;

      // ── Fast path: Supabase PostgREST (5s timeout → fast Base44 fallback) ─
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const resp = await fetch(url, {
          headers: { ...baseHeaders, Prefer: 'count=exact' },
          signal: controller.signal,
          keepalive: true, // reuse TCP connections — critical under 1,000-school load
        });
        clearTimeout(timeout);
        if (resp.ok) {
          const data = await resp.json();
          const range = resp.headers.get('content-range') || '';
          const total = range.includes('/')
            ? parseInt(range.split('/')[1]) || 0
            : (Array.isArray(data) ? data.length : 0);
          if (Array.isArray(data) && data.length > 0) {
            return { data: parseJsonStrings(data), total };
          }
          // Supabase returned empty — fall through to Base44 to check if
          // data exists there but hasn't synced to Supabase yet.
        }
      } catch { /* fall through to Base44 */ }

      // ── Fallback: Base44 entity API (service role) ────────────────────
      // Mirrors supabaseRead — if Supabase is down, slow, or empty, use the
      // Base44 entity API so the dashboard NEVER shows zeros when data exists.
      try {
        const entityObj = base44.asServiceRole.entities[entity];
        if (entityObj) {
          const fallbackFilter = { school_id: schoolId, ...parseFallbackFilter(extraParams) };
          const records = await entityObj.filter(fallbackFilter, undefined, limit, 0);
          if (records && records.length > 0) {
            return { data: records, total: records.length };
          }
          return { data: records || [], total: records?.length || 0 };
        }
      } catch { /* fall through */ }

      return { data: [], total: 0 };
    }

    const userRole = role || schoolUser.role;

    // ═══════════════════════════════════════════════════════════════════════
    // ADMIN — school-wide counts + recent items
    // ═══════════════════════════════════════════════════════════════════════
    if (userRole === 'admin') {
      const [
        studentsR, staffR, classesR, departmentsR,
        attendanceR, parentsR, branchesR, adminR,
      ] = await Promise.all([
        fetchWithCount('Student', ['order=created_date.desc'], 200),
        fetchWithCount('StaffMember', ['order=created_date.desc'], 200),
        fetchWithCount('Class', ['order=name.asc'], 200),
        fetchWithCount('Department', ['order=name.asc'], 100),
        fetchWithCount('Attendance', [`date=eq.${today}`], 1000),
        fetchWithCount('Parent', [], 1),
        fetchWithCount('Branch', [], 1),
        fetchWithCount('SchoolUser', ['role=eq.admin'], 1),
      ]);

      return Response.json({
        role: 'admin',
        students: studentsR.data,
        studentCount: studentsR.total,
        staff: staffR.data,
        staffCount: staffR.total,
        classes: classesR.data,
        departments: departmentsR.data,
        attendance: attendanceR.data,
        parentCount: parentsR.total,
        branchCount: branchesR.total,
        adminUser: adminR.data[0] || null,
      });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // STAFF — profile + classes + students + messages + point logs
    // ═══════════════════════════════════════════════════════════════════════
    if (userRole === 'staff') {
      const currentMonth = new Date().toISOString().slice(0, 7); // YYYY-MM

      const [
        staffR, classesR, studentsR, messagesR,
        myLogsR, monthLogsR, configR,
      ] = await Promise.all([
        fetchWithCount('StaffMember', [`user_id=eq.${session_user_id}`], 1),
        fetchWithCount('Class', ['order=name.asc'], 200),
        fetchWithCount('Student', ['order=created_date.desc'], 200),
        fetchWithCount('Message', ['order=created_date.desc'], 50),
        fetchWithCount('PointLog', [`staff_user_id=eq.${session_user_id}`, 'order=created_date.desc'], 500),
        fetchWithCount('PointLog', [`month_key=eq.${currentMonth}`, 'order=created_date.desc'], 200),
        fetchWithCount('RewardConfig', [], 1),
      ]);

      return Response.json({
        role: 'staff',
        staffProfile: staffR.data[0] || null,
        classes: classesR.data,
        students: studentsR.data,
        messages: messagesR.data,
        myLogs: myLogsR.data,
        monthLogs: monthLogsR.data,
        rewardConfig: configR.data[0] || null,
      });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // STUDENT — ONLY this student's data (server-side filtered, not listAll)
    // ═══════════════════════════════════════════════════════════════════════
    if (userRole === 'student') {
      const studentR = await fetchWithCount(
        'Student', [`user_id=eq.${session_user_id}`], 1
      );
      const student = studentR.data[0] || null;

      if (!student) {
        return Response.json({
          role: 'student',
          student: null, myClass: null, myDept: null,
          attendance: [], scores: [], messages: [],
        });
      }

      const studentId = student.id;
      const classId = student.class_id || '';
      const targetFilter = 'target=in.("all","students")';

      const [classR, deptR, attendanceR, scoresR, messagesR] = await Promise.all([
        classId
          ? fetchWithCount('Class', [`id=eq.${classId}`], 1)
          : Promise.resolve({ data: [], total: 0 }),
        student.department_id
          ? fetchWithCount('Department', [`id=eq.${student.department_id}`], 1)
          : Promise.resolve({ data: [], total: 0 }),
        fetchWithCount('Attendance', [`student_id=eq.${studentId}`, 'order=date.desc'], 1000),
        fetchWithCount('Score', [`student_id=eq.${studentId}`, 'order=created_date.desc'], 500),
        fetchWithCount('Message', [targetFilter, 'order=created_date.desc'], 50),
      ]);

      return Response.json({
        role: 'student',
        student,
        myClass: classR.data[0] || null,
        myDept: deptR.data[0] || null,
        attendance: attendanceR.data,
        scores: scoresR.data,
        messages: messagesR.data,
      });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // PARENT — only this parent's children's data (server-side filtered)
    // ═══════════════════════════════════════════════════════════════════════
    if (userRole === 'parent') {
      const parentR = await fetchWithCount(
        'Parent', [`user_id=eq.${session_user_id}`], 1
      );
      const parent = parentR.data[0] || null;

      if (!parent || !parent.student_ids || parent.student_ids.length === 0) {
        return Response.json({
          role: 'parent',
          parent: parent,
          students: [], classes: [], scores: [], attendance: [], messages: [],
        });
      }

      const studentIdList = parent.student_ids
        .map((id: string) => `"${String(id).replace(/"/g, '""')}"`)
        .join(',');
      const studentFilter = `id=in.(${studentIdList})`;

      const studentsR = await fetchWithCount(
        'Student', [studentFilter, 'order=full_name.asc'], 100
      );
      const children = studentsR.data;

      const classIds = [...new Set(children.map((c: any) => c.class_id).filter(Boolean))];
      const classFilter = classIds.length > 0
        ? `id=in.(${classIds.map((id: string) => `"${id}"`).join(',')})`
        : null;

      const childIdList = children
        .map((c: any) => `"${String(c.id).replace(/"/g, '""')}"`)
        .join(',');
      const childFilter = `student_id=in.(${childIdList})`;
      const targetFilter = 'target=in.("all","students")';

      const [classR, scoresR, attendanceR, messagesR] = await Promise.all([
        classFilter
          ? fetchWithCount('Class', [classFilter], 100)
          : Promise.resolve({ data: [], total: 0 }),
        children.length > 0
          ? fetchWithCount('Score', [childFilter, 'order=created_date.desc'], 1000)
          : Promise.resolve({ data: [], total: 0 }),
        children.length > 0
          ? fetchWithCount('Attendance', [childFilter, 'order=date.desc'], 1000)
          : Promise.resolve({ data: [], total: 0 }),
        fetchWithCount('Message', [targetFilter, 'order=created_date.desc'], 10),
      ]);

      return Response.json({
        role: 'parent',
        parent,
        students: children,
        classes: classR.data,
        scores: scoresR.data,
        attendance: attendanceR.data,
        messages: messagesR.data,
      });
    }

    return Response.json({ error: 'Unknown role' }, { status: 400 });
  } catch (error: any) {
    console.error('[dashboardData]', error);
    return Response.json(
      { error: 'An error occurred while processing your request' },
      { status: 500 }
    );
  }
}