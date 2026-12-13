import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { syncToSupabase } from "../../shared/supabaseSync.ts";

// ─────────────────────────────────────────────────────────────────────────
// PLATFORM DATA BACKEND FUNCTION  (SECURE)
//
// Replaces direct rawBase44 access from the browser.  Every operation is
// verified server-side against the PlatformAdmin session — the browser
// never holds a service-role client that could bypass tenant isolation.
//
// Actions: list | filter | get | create | update | delete | deleteMany | bulkCreate
//
// The requester_id is resolved to a PlatformAdmin record SERVER-SIDE.
// If the admin is not active, all operations are rejected.
// ─────────────────────────────────────────────────────────────────────────

async function verifyRequester(base44, requesterId) {
  if (!requesterId) return null;
  try {
    const requester = await base44.asServiceRole.entities.PlatformAdmin.get(requesterId);
    if (!requester || requester.status !== 'active') return null;
    return requester;
  } catch { return null; }
}

export default async function(req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    const { action, requester_id, entity } = body;

    // ── Every operation requires a verified PlatformAdmin session ──────
    const requester = await verifyRequester(base44, requester_id);
    if (!requester) {
      return Response.json({ error: 'Unauthorized: Active platform admin session required' }, { status: 403 });
    }

    const svc = base44.asServiceRole;

    // ── LIST ──────────────────────────────────────────────────────────
    if (action === 'list') {
      const { sort, limit } = body;
      const records = await svc.entities[entity].list(sort, limit);
      return Response.json({ result: records });
    }

    // ── FILTER ────────────────────────────────────────────────────────
    if (action === 'filter') {
      const { query, sort, limit, skip } = body;
      const records = await svc.entities[entity].filter(query || {}, sort, limit, skip);
      return Response.json({ result: records });
    }

    // ── GET ───────────────────────────────────────────────────────────
    if (action === 'get') {
      const { id } = body;
      const record = await svc.entities[entity].get(id);
      return Response.json({ result: record });
    }

    // ── CREATE ────────────────────────────────────────────────────────
    if (action === 'create') {
      const { data } = body;
      const record = await svc.entities[entity].create(data);
      const sr = await syncToSupabase(entity, 'insert', record);
      if (!sr.success) console.error('[platformData] Sync failed (create):', entity, sr.error);
      return Response.json({ result: record });
    }

    // ── UPDATE ────────────────────────────────────────────────────────
    if (action === 'update') {
      const { id, data } = body;
      const record = await svc.entities[entity].update(id, data);
      const sr = await syncToSupabase(entity, 'update', { id, ...data });
      if (!sr.success) console.error('[platformData] Sync failed (update):', entity, sr.error);
      return Response.json({ result: record });
    }

    // ── DELETE ────────────────────────────────────────────────────────
    if (action === 'delete') {
      const { id } = body;
      await svc.entities[entity].delete(id);
      const sr = await syncToSupabase(entity, 'delete', { id });
      if (!sr.success) console.error('[platformData] Sync failed (delete):', entity, sr.error);
      return Response.json({ result: { success: true } });
    }

    // ── DELETE MANY ───────────────────────────────────────────────────
    if (action === 'deleteMany') {
      const { query } = body;
      const records = await svc.entities[entity].filter(query || {}, undefined, 1000, 0);
      const result = await svc.entities[entity].deleteMany(query || {});
      for (const record of records) {
        const sr = await syncToSupabase(entity, 'delete', { id: record.id });
        if (!sr.success) console.error('[platformData] Sync failed (deleteMany):', entity, sr.error);
      }
      return Response.json({ result });
    }

    // ── BULK CREATE ───────────────────────────────────────────────────
    if (action === 'bulkCreate') {
      const { data } = body;
      const records = await svc.entities[entity].bulkCreate(data);
      if (records && records.length > 0) {
        const sr = await syncToSupabase(entity, 'bulkInsert', records);
        if (!sr.success) console.error('[platformData] Sync failed (bulkCreate):', entity, sr.error);
      }
      return Response.json({ result: records });
    }

    // ── LIST PAGINATED: server-side pagination + search for any entity ──
    // Used by the SuperAdmin All Schools page to avoid downloading all
    // schools at once.  Supports search by school_name, school_identifier,
    // or school_email (when the entity is School).
    if (action === 'list_paginated') {
      const { sort, page = 1, per_page = 20, search = '', search_fields } = body;
      const pageNum = Math.max(1, Number(page));
      const perPage = Math.min(100, Math.max(1, Number(per_page)));
      const searchLower = String(search || '').toLowerCase();
      const sortStr = sort || '-created_date';
      const skip = (pageNum - 1) * perPage;

      // ── No search: DB-level skip/limit ──
      if (!searchLower) {
        const pageRecords = await svc.entities[entity].list(sortStr, perPage, skip);

        // Streaming count
        let total = 0;
        let countSkip = 0;
        const COUNT_BATCH = 1000;
        while (true) {
          const batch = await svc.entities[entity].list(undefined, COUNT_BATCH, countSkip);
          total += batch.length;
          if (!batch.length || batch.length < COUNT_BATCH) break;
          countSkip += COUNT_BATCH;
        }

        return Response.json({ result: { records: pageRecords, total } });
      }

      // ── With search: stream batches, filter, stop early ──
      const fields = Array.isArray(search_fields) ? search_fields : ['school_name', 'school_identifier', 'school_email'];
      const needed = pageNum * perPage;
      const BATCH = 500;
      let streamSkip = 0;
      let matches = [];
      while (true) {
        const batch = await svc.entities[entity].list(sortStr, BATCH, streamSkip);
        if (!batch.length) break;
        for (const r of batch) {
          for (const f of fields) {
            if (r[f] && String(r[f]).toLowerCase().includes(searchLower)) {
              matches.push(r);
              break;
            }
          }
        }
        if (matches.length > needed || batch.length < BATCH) break;
        streamSkip += BATCH;
      }

      const total = matches.length;
      const pageRecords = matches.slice(skip, skip + perPage);
      return Response.json({ result: { records: pageRecords, total } });
    }

    return Response.json({ error: 'Unknown action: ' + action }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}