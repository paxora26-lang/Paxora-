import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// ─────────────────────────────────────────────────────────────────────────
// countStudentsBySchool — reads EVERY Student record (no school filter) via
// the service role, groups by school_id, and returns one { school_id, count }
// per school sorted by count descending.  Paginates with limit=500 + skip so
// it drains the full table, not just the first page.
//
// Note: the platform only accepts `export default async function(req)` as the
// handler — it is wired to Deno.serve internally, so this IS the Deno.serve
// entry point.
// ─────────────────────────────────────────────────────────────────────────

export default async function(req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;

    const BATCH = 500;
    let skip = 0;
    const counts: Record<string, number> = {};

    // Drain the entire Student table in 500-record pages.
    while (true) {
      const page = await svc.entities.Student.filter({}, '-created_date', BATCH, skip);
      if (!page || !page.length) break;
      for (const s of page) {
        const key = s.school_id;
        if (key) counts[key] = (counts[key] || 0) + 1;
      }
      if (page.length < BATCH) break;
      skip += BATCH;
    }

    const result = Object.entries(counts)
      .map(([school_id, count]) => ({ school_id, count }))
      .sort((a, b) => b.count - a.count);

    return Response.json(result);
  } catch (error: any) {
    console.error('[countStudentsBySchool]', error);
    return Response.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}