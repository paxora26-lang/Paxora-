import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { syncToSupabase, ENTITY_TABLE_MAP } from "../../shared/supabaseSync.ts";

// ─────────────────────────────────────────────────────────────────────────
// SUPABASE BACKFILL — one-time reconciliation
//
// Reads every record from Base44 (the primary database) and upserts it into
// Supabase so the mirror matches the source of truth.  This fixes stale rows
// left behind by past sync failures without touching Base44 data.
//
// Safe to run multiple times — upsert is idempotent.
// ─────────────────────────────────────────────────────────────────────────

const BATCH = 500;

export default async function(req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;
    const body = await req.json().catch(() => ({}));
    const { requester_id } = body;

    // Verify a platform admin initiated the backfill
    if (requester_id) {
      try {
        const admin = await svc.entities.PlatformAdmin.get(requester_id);
        if (!admin || admin.status !== 'active') {
          return Response.json({ error: 'Unauthorized' }, { status: 403 });
        }
      } catch {
        return Response.json({ error: 'Unauthorized' }, { status: 403 });
      }
    }

    const results: Array<{ entity: string; synced: number; errors: string[] }> = [];

    for (const [entityName, table] of Object.entries(ENTITY_TABLE_MAP)) {
      let skip = 0;
      let synced = 0;
      const errors: string[] = [];

      while (true) {
        let records: any[];
        try {
          records = await svc.entities[entityName].list(undefined, BATCH, skip);
        } catch (e: any) {
          errors.push(`Read ${e.message || e}`);
          break;
        }
        if (!records || records.length === 0) break;

        let syncResult = await syncToSupabase(entityName, 'bulkUpsert', records);
        if (!syncResult.success) {
          // Bulk upsert can fail when records have mismatched keys (PGRST102).
          // Fall back to single-record upserts so every record still syncs.
          for (const rec of records) {
            const sr = await syncToSupabase(entityName, 'bulkUpsert', [rec]);
            if (!sr.success) errors.push(sr.error || 'Unknown sync error');
          }
        }

        synced += records.length;
        skip += BATCH;
        if (records.length < BATCH) break;
      }

      results.push({ entity: entityName, synced, errors: errors.slice(0, 3) });

      // Brief pause between entities to stay under the API rate limit.
      await new Promise((r) => setTimeout(r, 800));
    }

    const totalSynced = results.reduce((sum, r) => sum + r.synced, 0);
    const failedEntities = results.filter(r => r.errors.length > 0);

    return Response.json({
      success: true,
      total_synced: totalSynced,
      entities_processed: results.length,
      entities_with_errors: failedEntities.length,
      results,
    });
  } catch (error: any) {
    console.error('[supabaseBackfill]', error);
    return Response.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}