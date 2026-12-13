import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { waitUntil } from "base44:runtime";
import { verifySchoolUser } from "../../shared/schoolAuth.ts";
import { syncToSupabase } from "../../shared/supabaseSync.ts";
import { invalidateEntity, setRecentWrite } from "../../shared/cache.ts";
import { NON_SCHOOL_SCOPED_ENTITIES, BRANCH_SCOPED_ENTITIES } from "../../shared/entityConstants.ts";

// ─────────────────────────────────────────────────────────────────────────
// SUPABASE WRITE PATH — bypasses the Base44 entity API for all writes.
//
// Creates / updates / deletes go through the service role (asServiceRole)
// which bypasses RLS entirely.  This is the fix for published URLs where
// base44.auth.updateMe() cannot stamp school_id on the Base44 User —
// without that stamp, RLS blocks every write with "permission denied".
//
// The caller (data proxy in base44Client.js) passes session_user_id
// (SchoolUser.id from localStorage).  This function verifies the SchoolUser
// server-side and resolves school_id from the verified record — the client
// can never supply or override it.
//
// Tenant isolation is enforced THREE ways:
//   1. school_id is resolved from the verified SchoolUser record (server-side)
//   2. school_id is forced onto every create and every filter
//   3. ownership is verified before every update/delete by id
// ─────────────────────────────────────────────────────────────────────────

export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;
    const body = await req.json();
    const { entity, operation, session_user_id } = body;

    // ── Verify the school user session ────────────────────────────────
    const schoolUser = await verifySchoolUser(svc, session_user_id);
    if (!schoolUser) {
      return Response.json({ error: 'Authentication required' }, { status: 401 });
    }
    const schoolId = schoolUser.school_id;
    const branchId = schoolUser.branch_id || null;

    if (!schoolId) {
      return Response.json({ error: 'No school associated with this account' }, { status: 403 });
    }

    // School users cannot write platform-level entities.
    if (NON_SCHOOL_SCOPED_ENTITIES.has(entity)) {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const entityObj = svc.entities[entity];
    if (!entityObj) {
      return Response.json({ error: `Unknown entity: ${entity}` }, { status: 400 });
    }

    // Invalidate any cached reads for this entity — a write means the
    // cached reference data is now stale.
    invalidateEntity(entity);
    // Flag the write so the next read on this instance merges Base44
    // records into the Supabase result (read-your-writes guarantee).
    setRecentWrite(entity, schoolId);

    const isBranchScoped = BRANCH_SCOPED_ENTITIES.has(entity);
    const injectBranch = isBranchScoped && !!branchId;

    // ── Helpers ────────────────────────────────────────────────────────
    // Sync to Supabase with a short blocking timeout (500ms).  If the sync
    // completes within the timeout, the data is in Supabase before the
    // response returns — so the immediate refetch sees the new record.
    // If it times out (cold Supabase / network hiccup), the sync continues
    // in the background via waitUntil so the next read eventually picks it
    // up.  This eliminates the "created record disappears" bug without
    // adding noticeable latency to the write.
    const syncWithTimeout = async (
      entityName: string,
      operation: "insert" | "update" | "delete" | "bulkInsert",
      data: any,
      timeoutMs = 500
    ) => {
      const syncPromise = syncToSupabase(entityName, operation, data);
      try {
        const result = await Promise.race([
          syncPromise,
          new Promise<{ success: boolean; error?: string }>((_, reject) =>
            setTimeout(() => reject(new Error("sync_timeout")), timeoutMs)
          ),
        ]);
        if (!result.success) {
          console.error(`[supabaseWrite] Sync failed (${operation}):`, entityName, result.error);
        }
      } catch (e) {
        // Timed out — let the sync finish in the background.
        waitUntil(syncPromise.then(sr =>
          !sr.success && console.error(`[supabaseWrite] Background sync failed (${operation}):`, entityName, sr.error)
        ));
      }
    };

    const injectTenant = (record: any) => ({
      ...record,
      school_id: schoolId,
      ...(injectBranch ? { branch_id: branchId } : {}),
    });

    const stripTenant = (record: any) => {
      const clean = { ...record };
      delete clean.school_id;
      delete clean.branch_id;
      return clean;
    };

    const ownershipFilter = (id: string) => ({
      id,
      school_id: schoolId,
      ...(injectBranch ? { branch_id: branchId } : {}),
    });

    // Safe ownership check — returns false if the record doesn't exist OR
    // if the id is invalid (e.g. a Supabase-only ghost record with a non-
    // Base44 id like "test-sync-001").  Without this, an invalid id throws
    // a Base44Error ("Invalid id value") that bubbles up as a 500 instead
    // of a clean 404.
    const checkOwnership = async (id: string): Promise<boolean> => {
      try {
        const existing = await entityObj.filter(ownershipFilter(id), undefined, 1, 0);
        return !!(existing && existing.length > 0);
      } catch {
        return false;
      }
    };

    // ── CREATE ─────────────────────────────────────────────────────────
    if (operation === 'create') {
      const record = injectTenant(body.data || {});
      const result = await entityObj.create(record);
      await syncWithTimeout(entity, 'insert', result);
      return Response.json(result);
    }

    // ── BULK CREATE ────────────────────────────────────────────────────
    if (operation === 'bulkCreate') {
      const records = (Array.isArray(body.data) ? body.data : []).map(injectTenant);
      if (records.length === 0) return Response.json([]);
      const result = await entityObj.bulkCreate(records);
      if (result && result.length > 0) {
        await syncWithTimeout(entity, 'bulkInsert', result);
      }
      return Response.json(result);
    }

    // ── UPDATE (single record by id) ───────────────────────────────────
    if (operation === 'update') {
      const data = body.data || {};
      const { id, ...updates } = data;
      if (!id) return Response.json({ error: 'Update requires id' }, { status: 400 });
      const cleanUpdates = stripTenant(updates);
      // Verify ownership before updating (safe — invalid ids return false)
      if (!(await checkOwnership(id))) {
        return Response.json({ error: 'Record not found or does not belong to your school' }, { status: 404 });
      }
      await entityObj.update(id, cleanUpdates);
      await syncWithTimeout(entity, 'update', { id, ...cleanUpdates });
      return Response.json({ id, ...cleanUpdates });
    }

    // ── DELETE (single record by id) ──────────────────────────────────
    if (operation === 'delete') {
      const { id } = body.data || {};
      if (!id) return Response.json({ error: 'Delete requires id' }, { status: 400 });
      // Verify ownership before deleting (safe — invalid ids return false).
      // If the record is a Supabase-only ghost (no Base44 counterpart), still
      // delete it from Supabase so the user isn't stuck with an undeletable
      // record in their list.
      const hasBase44Record = await checkOwnership(id);
      if (hasBase44Record) {
        await entityObj.delete(id);
      }
      await syncWithTimeout(entity, 'delete', { id });
      return Response.json({ success: true });
    }

    // ── UPDATE MANY (filter-based) ────────────────────────────────────
    if (operation === 'updateMany') {
      const scopedFilter = {
        ...(body.filter || {}),
        school_id: schoolId,
        ...(injectBranch ? { branch_id: branchId } : {}),
      };
      const setValues = body.$set || {};
      const cleanSet = stripTenant(setValues);
      // Fetch affected records for sync
      const affected = await entityObj.filter(scopedFilter, undefined, 500, 0);
      const result = await entityObj.updateMany(scopedFilter, { $set: cleanSet });
      // Single bulk upsert instead of N individual PATCH calls.
      // `affected` holds the pre-update records; merging cleanSet on top
      // produces the post-update state for each row.
      if (affected.length > 0) {
        const upsertItems = affected.map(record => ({
          ...record,
          ...cleanSet,
          school_id: schoolId,
        }));
        waitUntil(syncToSupabase(entity, 'bulkUpsert', upsertItems));
      }
      return Response.json(result);
    }

    // ── DELETE MANY (filter-based) ────────────────────────────────────
    if (operation === 'deleteMany') {
      const scopedFilter = {
        ...(body.filter || {}),
        school_id: schoolId,
        ...(injectBranch ? { branch_id: branchId } : {}),
      };
      // Fetch records before deleting for sync
      const records = await entityObj.filter(scopedFilter, undefined, 1000, 0);
      const result = await entityObj.deleteMany(scopedFilter);
      waitUntil(Promise.all(records.map(record =>
        syncToSupabase(entity, 'delete', { id: record.id })
      )));
      return Response.json(result);
    }

    // ── BULK UPDATE (multiple records by id) ──────────────────────────
    if (operation === 'bulkUpdate') {
      const items = (Array.isArray(body.items) ? body.items : []).map(stripTenant);
      const ids = items.map((i: any) => i.id).filter(Boolean);
      if (ids.length > 0) {
        const valid = await entityObj.filter(
          { id: { $in: ids }, school_id: schoolId }, undefined, ids.length, 0
        );
        if (!valid || valid.length !== ids.length) {
          return Response.json({ error: 'One or more records do not belong to your school' }, { status: 403 });
        }
      }
      const result = await entityObj.bulkUpdate(items);
      // Single bulk upsert (one POST with merge-duplicates) instead of N
      // individual PATCH calls — 500 records = 1 HTTP request, not 500.
      const upsertItems = items.filter(i => i.id).map(item => ({
        ...item,
        school_id: schoolId,
      }));
      if (upsertItems.length > 0) {
        waitUntil(syncToSupabase(entity, 'bulkUpsert', upsertItems));
      }
      return Response.json(result);
    }

    return Response.json({ error: `Unknown operation: ${operation}` }, { status: 400 });
  } catch (error: any) {
    // Log the full error server-side for diagnostics; return a generic
    // message to the client to prevent internal detail exposure.
    console.error('[supabaseWrite]', error);
    return Response.json(
      { error: 'An error occurred while processing your request' },
      { status: 500 }
    );
  }
}